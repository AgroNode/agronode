package telemetry

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"agronode/backend/internal/application/ports/outbound"
	domaintelemetry "agronode/backend/internal/domain/telemetry"
)

type Ingest struct {
	repository    outbound.TelemetryRepository
	sensorCatalog outbound.SensorCatalog
}

func NewIngest(repository outbound.TelemetryRepository, sensorCatalog outbound.SensorCatalog) *Ingest {
	return &Ingest{repository: repository, sensorCatalog: sensorCatalog}
}

func (useCase *Ingest) Execute(ctx context.Context, reading domaintelemetry.Reading) error {
	if useCase.repository == nil {
		return errors.New("telemetry repository is not configured")
	}
	if err := reading.Validate(); err != nil {
		return err
	}
	if strings.TrimSpace(reading.SensorID) == "" {
		return fmt.Errorf("%w: sensor id is required", domaintelemetry.ErrInvalidReading)
	}
	if useCase.sensorCatalog != nil {
		if err := useCase.sensorCatalog.Upsert(ctx, reading.DeviceID, reading.SensorID); err != nil {
			return fmt.Errorf("register telemetry sensor: %w", err)
		}
	}
	if err := useCase.repository.SaveTelemetry(ctx, reading); err != nil {
		return fmt.Errorf("save telemetry: %w", err)
	}

	return nil
}
