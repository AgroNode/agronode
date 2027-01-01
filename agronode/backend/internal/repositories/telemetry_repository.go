package repositories

import (
	"context"
	"errors"
	"time"

	"agronode/backend/internal/models"
)

var ErrNotFound = errors.New("telemetry not found")

type DateRange struct {
	StartDate *time.Time
	EndDate   *time.Time
}

// HistoryFilter narrows device history; zero values mean no restriction.
type HistoryFilter struct {
	DateRange
	SensorID string
	Limit    int
}

// DeviceOverview is the current state of one device.
type DeviceOverview struct {
	DeviceID string
	ZoneID   *uint
	Status   string
	GPS      *models.Position
	Sensors  []SensorOverview
}

// SensorOverview has no Value and At before the first reading.
type SensorOverview struct {
	SensorID string
	Value    *float64
	At       *time.Time
	Min      *float64
	Max      *float64
}

type TelemetryRepository interface {
	Save(context context.Context, reading models.TelemetryReading) error
	List(context context.Context) ([]models.TelemetryReading, error)
	ListByDeviceID(context context.Context, deviceID string) ([]models.TelemetryReading, error)
	ListByDeviceIDAndSensorID(context context.Context, deviceID, sensorID string) ([]models.TelemetryReading, error)
	ListByDeviceIDWithDateRange(context context.Context, deviceID string, dateRange DateRange) ([]models.TelemetryReading, error)
	ListHistory(context context.Context, deviceID string, filter HistoryFilter) ([]models.TelemetryReading, error)
	GetLatestByDeviceID(context context.Context, deviceID string) (models.TelemetryReading, error)
	ListOverview(context context.Context) ([]DeviceOverview, error)
}
