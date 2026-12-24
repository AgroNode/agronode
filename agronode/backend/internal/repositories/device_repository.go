package repositories

import (
	"context"
	"errors"
	"time"

	"agronode/backend/internal/models"
)

var ErrDeviceNotFound = errors.New("device not found")
var ErrDuplicateHardwareID = errors.New("hardware id already registered")

// ErrHardwareIDMismatch means the device already exists with a different hardware ID.
var ErrHardwareIDMismatch = errors.New("device already registered with a different hardware id")

type DeviceListQuery struct {
	Page   int
	Limit  int
	Status string
	Search string
	Tags   []string
}

type DeviceRepository interface {
	Create(ctx context.Context, device *models.Device) error
	GetByDeviceID(ctx context.Context, deviceID string) (*models.Device, error)
	// Update never writes ownership, hardware ID or provisioning fields: callers hold a copy that may be stale.
	Update(ctx context.Context, device *models.Device) error
	// BindRegistration atomically claims an unowned device for organizationID and fills in a missing hardware ID.
	// Nil arguments are left alone; a value that is already set is never replaced.
	BindRegistration(ctx context.Context, deviceID string, organizationID *uint, hardwareID *string) error
	List(ctx context.Context, query DeviceListQuery) ([]models.Device, error)
	ListInactiveOnline(ctx context.Context, inactiveSince time.Time) ([]models.Device, error)
}
