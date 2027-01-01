package repositories

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"agronode/backend/internal/models"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type GormDeviceRepository struct {
	database *gorm.DB
}

func NewGormDeviceRepository(database *gorm.DB) *GormDeviceRepository {
	return &GormDeviceRepository{database: database}
}

// Create creates a new device or returns existing one (idempotent); device is reloaded with the stored row.
func (repository *GormDeviceRepository) Create(ctx context.Context, device *models.Device) error {
	// Another registration may insert the same device_id after the caller's lookup, so ownership and hardware ID
	// are checked by the upsert itself. Both are only filled in when missing, never overwritten.
	result := repository.database.WithContext(ctx).
		Clauses(clause.OnConflict{
			Columns: []clause.Column{{Name: "device_id"}},
			DoUpdates: clause.Set{
				{Column: clause.Column{Name: "updated_at"}, Value: gorm.Expr("excluded.updated_at")},
				{Column: clause.Column{Name: "organization_id"}, Value: gorm.Expr("COALESCE(NULLIF(devices.organization_id, 0), excluded.organization_id)")},
				{Column: clause.Column{Name: "hardware_id"}, Value: gorm.Expr("COALESCE(NULLIF(devices.hardware_id, ''), excluded.hardware_id)")},
			},
			Where: clause.Where{Exprs: []clause.Expression{
				gorm.Expr("(excluded.organization_id IS NULL OR COALESCE(devices.organization_id, 0) IN (0, excluded.organization_id))"),
				gorm.Expr("(excluded.hardware_id IS NULL OR COALESCE(devices.hardware_id, '') IN ('', excluded.hardware_id))"),
			}},
		}).
		Create(device)

	if result.Error != nil {
		return translateHardwareIDError(result.Error)
	}

	if result.RowsAffected == 0 {
		return repository.registrationConflict(ctx, device.DeviceID, device.OrganizationID)
	}

	var stored models.Device
	if err := repository.database.WithContext(ctx).Where("device_id = ?", device.DeviceID).First(&stored).Error; err != nil {
		return err
	}
	*device = stored

	return nil
}

// registrationConflict explains why a conditional registration write matched no row.
// A foreign or missing device must look the same to the caller.
func (repository *GormDeviceRepository) registrationConflict(ctx context.Context, deviceID string, organizationID *uint) error {
	var stored models.Device
	if err := repository.database.WithContext(ctx).Where("device_id = ?", deviceID).First(&stored).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrDeviceNotFound
		}
		return err
	}
	if organizationID != nil && stored.OrganizationID != nil && *stored.OrganizationID != 0 && *stored.OrganizationID != *organizationID {
		return ErrDeviceNotFound
	}

	return ErrHardwareIDMismatch
}

// GetByDeviceID retrieves a device by its device_id
func (repository *GormDeviceRepository) GetByDeviceID(ctx context.Context, deviceID string) (*models.Device, error) {
	var device models.Device
	db := repository.database.WithContext(ctx).
		Where("device_id = ?", deviceID)

	if organizationID, ok := organizationIDFromContext(ctx); ok {
		db = db.Where("organization_id = ?", organizationID)
	}

	if err := db.
		First(&device).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrDeviceNotFound
		}
		return nil, err
	}

	return &device, nil
}

// fieldsWithDedicatedWriters are excluded from Update, whose callers read the whole row first: writing their
// copy back could undo a concurrent claim, move, revocation or credential rotation.
var fieldsWithDedicatedWriters = []string{
	"OrganizationID", "ZoneID", "HardwareID",
	"MQTTUsername", "MQTTPasswordHash", "LifecycleStatus", "RegisteredAt", "CredentialsRotatedAt",
}

// Update updates an existing device
func (repository *GormDeviceRepository) Update(ctx context.Context, device *models.Device) error {
	device.UpdatedAt = time.Now()
	result := repository.database.WithContext(ctx).
		Model(device).
		Omit(fieldsWithDedicatedWriters...).
		Updates(device)

	if result.Error != nil {
		return result.Error
	}

	if result.RowsAffected == 0 {
		return ErrDeviceNotFound
	}

	return nil
}

// BindRegistration uses one conditional UPDATE, so a conflict on either value changes neither.
func (repository *GormDeviceRepository) BindRegistration(ctx context.Context, deviceID string, organizationID *uint, hardwareID *string) error {
	db := repository.database.WithContext(ctx).Model(&models.Device{}).Where("device_id = ?", deviceID)
	values := map[string]any{"updated_at": time.Now()}

	if organizationID != nil {
		db = db.Where("(organization_id IS NULL OR organization_id = 0 OR organization_id = ?)", *organizationID)
		values["organization_id"] = *organizationID
	}
	if hardwareID != nil {
		db = db.Where("(hardware_id IS NULL OR hardware_id = '' OR hardware_id = ?)", *hardwareID)
		values["hardware_id"] = *hardwareID
	}

	result := db.Updates(values)
	if result.Error != nil {
		return translateHardwareIDError(result.Error)
	}
	if result.RowsAffected > 0 {
		return nil
	}

	return repository.registrationConflict(ctx, deviceID, organizationID)
}

// List retrieves devices with pagination, optional status filter and search
func (repository *GormDeviceRepository) List(ctx context.Context, query DeviceListQuery) ([]models.Device, error) {
	db := repository.database.WithContext(ctx).Model(&models.Device{})

	if organizationID, ok := organizationIDFromContext(ctx); ok {
		db = db.Where("organization_id = ?", organizationID)
	}

	if query.Status != "" {
		db = db.Where("status = ?", query.Status)
	}

	if query.Search != "" {
		likeTerm := "%" + strings.TrimSpace(query.Search) + "%"
		db = db.Where("device_id ILIKE ? OR firmware_version ILIKE ?", likeTerm, likeTerm)
	}

	if len(query.Tags) > 0 {
		tagsJSON, marshalErr := json.Marshal(query.Tags)
		if marshalErr != nil {
			return nil, marshalErr
		}
		db = db.Where("tags @> ?::jsonb", string(tagsJSON))
	}

	var devices []models.Device
	err := db.
		Order("created_at DESC").
		Offset((query.Page - 1) * query.Limit).
		Limit(query.Limit).
		Find(&devices).Error

	if err != nil {
		return nil, err
	}

	return devices, nil
}

// ListInactiveOnline retrieves online devices that haven't been seen since the given time
func (repository *GormDeviceRepository) ListInactiveOnline(ctx context.Context, inactiveSince time.Time) ([]models.Device, error) {
	var devices []models.Device
	db := repository.database.WithContext(ctx).
		Where("status = ? AND (last_seen IS NULL OR last_seen < ?)", models.DeviceStatusOnline, inactiveSince)

	if organizationID, ok := organizationIDFromContext(ctx); ok {
		db = db.Where("organization_id = ?", organizationID)
	}

	err := db.
		Order("last_seen ASC").
		Find(&devices).Error

	if err != nil {
		return nil, err
	}

	return devices, nil
}

// translateHardwareIDError maps a unique-constraint violation on hardware_id to ErrDuplicateHardwareID.
func translateHardwareIDError(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" && strings.Contains(pgErr.ConstraintName, "hardware_id") {
		return ErrDuplicateHardwareID
	}

	// SQLite (used in tests) reports "UNIQUE constraint failed: devices.hardware_id".
	if strings.Contains(err.Error(), "UNIQUE constraint failed: devices.hardware_id") {
		return ErrDuplicateHardwareID
	}

	return err
}
