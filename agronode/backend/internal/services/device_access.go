package services

import (
	"context"
	"errors"

	"agronode/backend/internal/models"
	"agronode/backend/internal/tenancy"
)

// DeviceLookup finds a device within the organization scope carried by the context.
type DeviceLookup interface {
	GetByDeviceID(ctx context.Context, deviceID string) (*models.Device, error)
}

// ensureDeviceAccess returns repositories.ErrDeviceNotFound when the context is
// scoped to an organization that does not own the device. A context without an
// organization (an unscoped admin or an internal caller) may access any device.
func ensureDeviceAccess(ctx context.Context, devices DeviceLookup, deviceID string) error {
	if _, scoped := tenancy.OrganizationIDFromContext(ctx); !scoped {
		return nil
	}

	if devices == nil {
		return errors.New("device lookup is not configured")
	}

	_, err := devices.GetByDeviceID(ctx, deviceID)
	return err
}
