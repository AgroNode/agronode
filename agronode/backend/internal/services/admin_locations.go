package services

import (
	"context"

	"agronode/backend/internal/repositories"
)

// CreateLocation adds a farm to an organization, a field to a farm or a zone to a field, and returns its ID.
func (service *AdminService) CreateLocation(ctx context.Context, level repositories.LocationLevel, parentID uint, name string) (uint, error) {
	name, err := normalizeName(name)
	if err != nil {
		return 0, err
	}
	id, err := service.repository.CreateLocation(ctx, level, parentID, name)
	if err != nil {
		return 0, err
	}
	service.audit(ctx, level.Name+".created", "id", id, "parentId", parentID)
	return id, nil
}

func (service *AdminService) RenameLocation(ctx context.Context, level repositories.LocationLevel, id uint, name string) error {
	name, err := normalizeName(name)
	if err != nil {
		return err
	}
	if err := service.repository.RenameLocation(ctx, level, id, name); err != nil {
		return err
	}
	service.audit(ctx, level.Name+".renamed", "id", id)
	return nil
}

func (service *AdminService) DeleteLocation(ctx context.Context, level repositories.LocationLevel, id uint) error {
	if err := service.repository.DeleteLocation(ctx, level, id); err != nil {
		return err
	}
	service.audit(ctx, level.Name+".deleted", "id", id)
	return nil
}

// SetDeviceZone places a device in a zone of its organization; a nil zone removes it from its zone.
func (service *AdminService) SetDeviceZone(ctx context.Context, deviceID string, zoneID *uint) error {
	if err := validateDeviceID(deviceID); err != nil {
		return err
	}
	if err := service.repository.SetDeviceZone(ctx, deviceID, zoneID); err != nil {
		return err
	}
	service.audit(ctx, "device.zone_changed", "deviceId", deviceID, "zoneId", zoneID)
	return nil
}
