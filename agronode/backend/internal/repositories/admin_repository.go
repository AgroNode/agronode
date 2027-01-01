package repositories

import (
	"context"
	"errors"
	"strings"
	"time"

	"agronode/backend/internal/models"
	"gorm.io/gorm"
)

var (
	ErrOrganizationNotFound  = errors.New("organization not found")
	ErrOrganizationNameTaken = errors.New("organization name is already in use")
	ErrOrganizationNotEmpty  = errors.New("organization still has devices, accounts or farms")
	ErrEmailTaken            = errors.New("email is already in use")
	ErrDeviceLinkedByRules   = errors.New("device is linked with another device by automation rules")
)

// OrganizationOverview is an organization with the number of devices and accounts in it.
type OrganizationOverview struct {
	ID          uint
	Name        string
	DeviceCount int64
	UserCount   int64
}

// GormAdminRepository manages all organizations, so it ignores the organization scope in the context.
type GormAdminRepository struct {
	database *gorm.DB
}

func NewGormAdminRepository(database *gorm.DB) *GormAdminRepository {
	return &GormAdminRepository{database: database}
}

// lockTable serializes writers whose uniqueness check is not backed by an index.
func lockTable(tx *gorm.DB, table string) error {
	if tx.Dialector.Name() != "postgres" {
		return nil
	}
	return tx.Exec("LOCK TABLE " + table + " IN SHARE ROW EXCLUSIVE MODE").Error
}

func (repository *GormAdminRepository) ListOrganizations(ctx context.Context) ([]OrganizationOverview, error) {
	organizations := make([]OrganizationOverview, 0)
	err := repository.database.WithContext(ctx).Table("organizations").
		Select(`id, name,
			(SELECT COUNT(*) FROM devices WHERE devices.organization_id = organizations.id) AS device_count,
			(SELECT COUNT(*) FROM users WHERE users.organization_id = organizations.id) AS user_count`).
		Order("id ASC").Scan(&organizations).Error
	return organizations, err
}

func ensureNameFree(tx *gorm.DB, name string, exceptID uint) error {
	var count int64
	if err := tx.Model(&models.Organization{}).Where("LOWER(name) = LOWER(?) AND id <> ?", name, exceptID).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return ErrOrganizationNameTaken
	}
	return nil
}

func (repository *GormAdminRepository) CreateOrganization(ctx context.Context, name string) (*models.Organization, error) {
	organization := &models.Organization{Name: name}
	err := repository.database.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockTable(tx, "organizations"); err != nil {
			return err
		}
		if err := ensureNameFree(tx, name, 0); err != nil {
			return err
		}
		if tx.Dialector.Name() == "postgres" {
			// Bootstrap inserts its organization with a fixed ID, which leaves the sequence behind.
			// It never moves back, so the ID of a deleted organization is not reused.
			if err := tx.Exec(`SELECT setval('organizations_id_seq', GREATEST(last_value, (SELECT COALESCE(MAX(id), 1) FROM organizations)))
				FROM organizations_id_seq`).Error; err != nil {
				return err
			}
		}
		// The slug stays NULL: it is unique, so two empty ones would collide.
		return tx.Omit("Slug").Create(organization).Error
	})
	if err != nil {
		return nil, err
	}
	return organization, nil
}

func (repository *GormAdminRepository) RenameOrganization(ctx context.Context, id uint, name string) error {
	return repository.database.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockTable(tx, "organizations"); err != nil {
			return err
		}
		if err := ensureNameFree(tx, name, id); err != nil {
			return err
		}
		result := tx.Model(&models.Organization{}).Where("id = ?", id).
			Updates(map[string]any{"name": name, "updated_at": time.Now()})
		if result.Error == nil && result.RowsAffected == 0 {
			return ErrOrganizationNotFound
		}
		return result.Error
	})
}

// DeleteOrganization removes an organization only while it has no devices, accounts or farms.
func (repository *GormAdminRepository) DeleteOrganization(ctx context.Context, id uint) error {
	result := repository.database.WithContext(ctx).Exec(`DELETE FROM organizations WHERE id = ?
		AND NOT EXISTS (SELECT 1 FROM devices WHERE organization_id = organizations.id)
		AND NOT EXISTS (SELECT 1 FROM users WHERE organization_id = organizations.id)
		AND NOT EXISTS (SELECT 1 FROM asset_groups WHERE organization_id = organizations.id)`, id)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected > 0 {
		return nil
	}
	if err := repository.requireOrganization(ctx, id); err != nil {
		return err
	}
	return ErrOrganizationNotEmpty
}

func (repository *GormAdminRepository) requireOrganization(ctx context.Context, id uint) error {
	return organizationExists(repository.database.WithContext(ctx), id)
}

func organizationExists(tx *gorm.DB, id uint) error {
	var count int64
	if err := tx.Model(&models.Organization{}).Where("id = ?", id).Count(&count).Error; err != nil {
		return err
	}
	if count == 0 {
		return ErrOrganizationNotFound
	}
	return nil
}

func (repository *GormAdminRepository) ListUsers(ctx context.Context, organizationID uint) ([]models.User, error) {
	if err := repository.requireOrganization(ctx, organizationID); err != nil {
		return nil, err
	}
	users := make([]models.User, 0)
	err := repository.database.WithContext(ctx).Where("organization_id = ?", organizationID).Order("id ASC").Find(&users).Error
	return users, err
}

// CreateUser requires an email that no account has, because login looks accounts up by email alone.
func (repository *GormAdminRepository) CreateUser(ctx context.Context, user *models.User) error {
	return repository.database.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockTable(tx, "users"); err != nil {
			return err
		}
		if err := organizationExists(tx, user.OrganizationID); err != nil {
			return err
		}
		var count int64
		if err := tx.Model(&models.User{}).Where("LOWER(email) = ?", strings.ToLower(user.Email)).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return ErrEmailTaken
		}
		return tx.Create(user).Error
	})
}

// organizationUser matches organization accounts only; administrators are not managed here.
func (repository *GormAdminRepository) organizationUser(ctx context.Context, id uint) *gorm.DB {
	return repository.database.WithContext(ctx).Model(&models.User{}).Where("id = ? AND role = ?", id, models.UserRoleOrganization)
}

func (repository *GormAdminRepository) SetPassword(ctx context.Context, id uint, passwordHash string, now time.Time) error {
	result := repository.organizationUser(ctx, id).
		Updates(map[string]any{"password_hash": passwordHash, "password_changed_at": now, "updated_at": now})
	if result.Error == nil && result.RowsAffected == 0 {
		return ErrUserNotFound
	}
	return result.Error
}

func (repository *GormAdminRepository) DeleteUser(ctx context.Context, id uint) error {
	result := repository.organizationUser(ctx, id).Delete(&models.User{})
	if result.Error == nil && result.RowsAffected == 0 {
		return ErrUserNotFound
	}
	return result.Error
}

func (repository *GormAdminRepository) FindAccount(ctx context.Context, email string, organizationID uint) (*models.User, error) {
	var user models.User
	err := repository.database.WithContext(ctx).
		Where("LOWER(email) = ? AND organization_id = ?", strings.ToLower(email), organizationID).First(&user).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrUserNotFound
	}
	if err != nil {
		return nil, err
	}
	return &user, nil
}

// MoveDevice changes the owner of a device. Its readings and its own limits follow it. A rule between two devices
// would let one organization control a device of another, so the move is refused until such rules are removed.
func (repository *GormAdminRepository) MoveDevice(ctx context.Context, deviceID string, organizationID uint) error {
	return repository.database.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := organizationExists(tx, organizationID); err != nil {
			return err
		}

		var device models.Device
		if err := tx.Where("device_id = ?", deviceID).First(&device).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrDeviceNotFound
			}
			return err
		}
		if device.OrganizationID != nil && *device.OrganizationID == organizationID {
			return nil
		}

		var links int64
		if err := tx.Model(&models.SensorTriggerEntity{}).
			Where("(device_id = ? AND COALESCE(target_device_id, '') NOT IN ('', ?)) OR (target_device_id = ? AND device_id <> ?)",
				deviceID, deviceID, deviceID, deviceID).
			Count(&links).Error; err != nil {
			return err
		}
		if links > 0 {
			return ErrDeviceLinkedByRules
		}

		// The zone belongs to the previous organization.
		return tx.Model(&models.Device{}).Where("device_id = ?", deviceID).
			Updates(map[string]any{"organization_id": organizationID, "asset_unit_id": nil, "updated_at": time.Now()}).Error
	})
}
