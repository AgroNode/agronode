package inbound

import (
	"context"

	domaintelemetry "agronode/backend/internal/domain/telemetry"
)

type TelemetryIngestor interface {
	IngestTelemetry(context.Context, domaintelemetry.Reading) error
}
