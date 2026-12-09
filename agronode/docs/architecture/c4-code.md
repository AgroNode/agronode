# C4 – Code (Telemetry Ingestion)

This level shows the migrated telemetry ingestion path. Paths are relative to
`backend/internal/`.

```mermaid
classDiagram
    class TelemetryIngestor {
        <<interface, inbound port>>
        +IngestTelemetry(ctx, Reading) error
    }
    class TelemetryRepository {
        <<interface, outbound port>>
        +SaveTelemetry(ctx, Reading) error
    }
    class SensorCatalog {
        <<interface, outbound port>>
        +Upsert(ctx, deviceID, sensorID) error
    }
    class Ingest {
        <<use case>>
        +Execute(ctx, Reading) error
    }
    class Reading {
        <<domain>>
        DeviceID
        SensorID
        Sensors
        CreatedAt
        Meta
        +Validate() error
    }
    class TelemetryService {
        +IngestTelemetry(ctx, Reading) error
        +ProcessTelemetry(ctx, TelemetryReading) error
    }
    class TimescaleTelemetryRepository {
        <<adapter>>
        +SaveTelemetry(ctx, Reading) error
    }
    class GormSensorRepository {
        +Upsert(ctx, deviceID, sensorID) error
    }

    TelemetryIngestor <|.. TelemetryService
    TelemetryService --> Ingest
    Ingest --> Reading
    Ingest --> TelemetryRepository
    Ingest --> SensorCatalog
    TelemetryRepository <|.. TimescaleTelemetryRepository
    SensorCatalog <|.. GormSensorRepository
```

## Sequence

```mermaid
sequenceDiagram
    participant D as ESP32
    participant M as mqtt.Client
    participant S as TelemetryService
    participant U as Ingest
    participant C as SensorCatalog
    participant R as Timescale adapter
    participant H as Realtime hub

    D->>M: publish agronode/{id}/telemetry
    M->>S: IngestTelemetry(Reading)
    S->>U: Execute(Reading)
    U->>U: Reading.Validate()
    U->>C: Upsert(deviceID, sensorID)
    U->>R: SaveTelemetry(Reading)
    S->>H: Publish(reading)
    S->>S: evaluate sensor triggers
```

## Source files

| Element | File |
|---------|------|
| Inbound port | `application/ports/inbound/telemetry.go` |
| Outbound ports | `application/ports/outbound/telemetry.go`, `activation_publisher.go` |
| Use case | `application/usecases/telemetry/ingest.go` |
| Domain reading | `domain/telemetry/reading.go` |
| Timescale adapter | `adapters/outbound/timescale/telemetry_repository.go` |
| Service | `services/telemetry_service.go` |
| Wiring | `../cmd/api/main.go` |
