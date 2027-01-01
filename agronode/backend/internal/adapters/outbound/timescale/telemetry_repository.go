package timescale

import (
	"context"
	"errors"

	domaintelemetry "agronode/backend/internal/domain/telemetry"
	"agronode/backend/internal/models"
)

type telemetryStorage interface {
	Save(context.Context, models.TelemetryReading) error
}

type TelemetryRepository struct {
	storage telemetryStorage
}

func NewTelemetryRepository(storage telemetryStorage) *TelemetryRepository {
	return &TelemetryRepository{storage: storage}
}

func (repository *TelemetryRepository) SaveTelemetry(ctx context.Context, reading domaintelemetry.Reading) error {
	if repository.storage == nil {
		return errors.New("timescale telemetry storage is not configured")
	}

	model := models.TelemetryReading{
		DeviceID:  reading.DeviceID,
		SensorID:  reading.SensorID,
		Sensors:   reading.Sensors,
		CreatedAt: reading.CreatedAt,
	}
	if reading.Meta != nil {
		model.Meta = &models.DeviceMeta{
			Firmware: reading.Meta.Firmware,
			IP:       reading.Meta.IP,
			RSSI:     reading.Meta.RSSI,
			Uptime:   reading.Meta.Uptime,
			GPS:      (*models.Position)(reading.Meta.GPS),
		}
	}

	return repository.storage.Save(ctx, model)
}
