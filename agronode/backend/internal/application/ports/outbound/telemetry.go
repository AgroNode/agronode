package outbound

import (
	"context"

	domaintelemetry "agronode/backend/internal/domain/telemetry"
)

type TelemetryRepository interface {
	SaveTelemetry(context.Context, domaintelemetry.Reading) error
}

type SensorCatalog interface {
	Upsert(context.Context, string, string) error
}
