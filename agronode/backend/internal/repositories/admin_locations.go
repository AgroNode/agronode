package repositories

import (
	"context"
	"errors"
	"time"

	"agronode/backend/internal/models"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	ErrLocationNotFound  = errors.New("location not found")
	ErrLocationNameTaken = errors.New("name is already in use at this location")
	ErrLocationNotEmpty  = errors.New("location is not empty")
)

// LocationLevel is one level between an organization and its devices: farm, field or zone.
type LocationLevel struct {
	Name         string
	table        string
	parentTable  string
	parentColumn string
	childTable   string
	childColumn  string
}

var (
	FarmLevel = LocationLevel{Name: "farm", table: "asset_groups", parentTable: "organizations", parentColumn: "organization_id",
		childTable: "asset_sections", childColumn: "asset_group_id"}
	FieldLevel = LocationLevel{Name: "field", table: "asset_sections", parentTable: "asset_groups", parentColumn: "asset_group_id",
		childTable: "asset_units", childColumn: "asset_section_id"}
	ZoneLevel = LocationLevel{Name: "zone", table: "asset_units", parentTable: "asset_sections", parentColumn: "asset_section_id",
		childTable: "devices", childColumn: "asset_unit_id"}
)

func ensureLocationNameFree(tx *gorm.DB, level LocationLevel, parentID uint, name string, exceptID uint) error {
	var count int64
	if err := tx.Table(level.table).Where(level.parentColumn+" = ? AND LOWER(name) = LOWER(?) AND id <> ?", parentID, name, exceptID).
		Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return ErrLocationNameTaken
	}
	return nil
}

// CreateLocation adds a farm to an organization, a field to a farm or a zone to a field, and returns its ID.
func (repository *GormAdminRepository) CreateLocation(ctx context.Context, level LocationLevel, parentID uint, name string) (uint, error) {
	var id uint
	err := repository.database.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockTable(tx, level.table); err != nil {
			return err
		}

		organizationID := parentID
		if level.parentTable == "organizations" {
			if err := organizationExists(tx, parentID); err != nil {
				return err
			}
		} else {
			result := tx.Table(level.parentTable).Select("organization_id").Where("id = ?", parentID).Scan(&organizationID)
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected == 0 {
				return ErrLocationNotFound
			}
		}
		if err := ensureLocationNameFree(tx, level, parentID, name, 0); err != nil {
			return err
		}

		now := time.Now()
		switch level.table {
		case FarmLevel.table:
			farm := models.Farm{OrganizationID: organizationID, Name: name, CreatedAt: now, UpdatedAt: now}
			err := tx.Create(&farm).Error
			id = farm.ID
			return err
		case FieldLevel.table:
			field := models.Field{OrganizationID: organizationID, FarmID: &parentID, Name: name, CreatedAt: now, UpdatedAt: now}
			err := tx.Create(&field).Error
			id = field.ID
			return err
		default:
			zone := models.Zone{OrganizationID: organizationID, FieldID: parentID, Name: name, CreatedAt: now, UpdatedAt: now}
			err := tx.Create(&zone).Error
			id = zone.ID
			return err
		}
	})
	return id, err
}

func (repository *GormAdminRepository) RenameLocation(ctx context.Context, level LocationLevel, id uint, name string) error {
	return repository.database.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := lockTable(tx, level.table); err != nil {
			return err
		}
		var parentID uint
		result := tx.Table(level.table).Select("COALESCE("+level.parentColumn+", 0)").Where("id = ?", id).Scan(&parentID)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return ErrLocationNotFound
		}
		if err := ensureLocationNameFree(tx, level, parentID, name, id); err != nil {
			return err
		}
		return tx.Table(level.table).Where("id = ?", id).Updates(map[string]any{"name": name, "updated_at": time.Now()}).Error
	})
}

// DeleteLocation removes a location only while it is empty. The row lock makes a concurrent insert below it wait, so
// the database cannot cascade the delete to something that was just added.
func (repository *GormAdminRepository) DeleteLocation(ctx context.Context, level LocationLevel, id uint) error {
	return repository.database.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var found uint
		result := tx.Table(level.table).Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").Where("id = ?", id).Scan(&found)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return ErrLocationNotFound
		}
		var children int64
		if err := tx.Table(level.childTable).Where(level.childColumn+" = ?", id).Count(&children).Error; err != nil {
			return err
		}
		if children > 0 {
			return ErrLocationNotEmpty
		}
		return tx.Exec("DELETE FROM "+level.table+" WHERE id = ?", id).Error
	})
}

// SetDeviceZone puts a device into a zone of its own organization. A nil zone takes it out of its zone.
func (repository *GormAdminRepository) SetDeviceZone(ctx context.Context, deviceID string, zoneID *uint) error {
	tx := repository.database.WithContext(ctx)
	update := tx.Model(&models.Device{}).Where("device_id = ?", deviceID)
	if zoneID != nil {
		// Part of the update, so a concurrent move to another organization cannot slip in between.
		update = update.Where("organization_id = (SELECT organization_id FROM asset_units WHERE id = ?)", *zoneID)
	}
	result := update.Updates(map[string]any{"asset_unit_id": zoneID, "updated_at": time.Now()})
	if result.Error != nil || result.RowsAffected > 0 {
		return result.Error
	}

	var devices int64
	if err := tx.Model(&models.Device{}).Where("device_id = ?", deviceID).Count(&devices).Error; err != nil {
		return err
	}
	if devices == 0 {
		return ErrDeviceNotFound
	}
	return ErrLocationNotFound
}

// SetZoneBoundary stores the corners of a zone on the map; nil removes them.
func (repository *GormAdminRepository) SetZoneBoundary(ctx context.Context, zoneID uint, boundary [][2]float64) error {
	result := repository.database.WithContext(ctx).Model(&models.Zone{}).Where("id = ?", zoneID).
		Select("boundary", "updated_at").Updates(&models.Zone{Boundary: boundary, UpdatedAt: time.Now()})
	if result.Error == nil && result.RowsAffected == 0 {
		return ErrLocationNotFound
	}
	return result.Error
}
