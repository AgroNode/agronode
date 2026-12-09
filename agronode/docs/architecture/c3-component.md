# C3 – Components (Backend API)

The backend is moving incrementally to a hexagonal (ports and adapters)
layout. See [ARHITEKTURA.md](../../backend/docs/ARHITEKTURA.md) for details.
Paths below are relative to `backend/internal/`.

```mermaid
flowchart TB
    subgraph Inbound
        http[HTTP handlers<br/>handlers/, server/]
        ws[Realtime hub<br/>realtime/]
        mqttin[MQTT client<br/>mqtt/]
    end

    subgraph Application
        tsvc[TelemetryService<br/>services/]
        dsvc[Device, Organization,<br/>Auth services]
        ingest[Ingest use case<br/>application/usecases/telemetry]
        ports[Ports<br/>application/ports]
    end

    subgraph Domain
        dom[device, telemetry, trigger<br/>domain/]
        fuzzy[Fuzzy engine<br/>fuzzy/]
    end

    subgraph Outbound
        tsadapter[Timescale adapter<br/>adapters/outbound/timescale]
        repos[GORM repositories<br/>repositories/]
        worker[Offline detection worker<br/>workers/]
    end

    http --> tsvc
    http --> dsvc
    mqttin --> tsvc
    tsvc --> ingest
    ingest --> dom
    ingest --> ports
    tsvc --> fuzzy
    tsvc --> ws
    tsvc -- activation --> mqttin
    ports -. implemented by .-> tsadapter
    ports -. implemented by .-> repos
    tsadapter --> repos
    dsvc --> repos
    worker --> dsvc
    repos --> db[(PostgreSQL / TimescaleDB)]
```

## Components

| Component | Location | Responsibility |
|-----------|----------|----------------|
| HTTP handlers | `handlers/`, `server/` | REST routes, validation, session auth, CORS |
| MQTT client | `mqtt/` | Parses telemetry, status, and registration; publishes activation commands |
| Realtime hub | `realtime/` | WebSocket fan-out of telemetry and device events |
| TelemetryService | `services/telemetry_service.go` | Orchestrates ingestion, broadcast, presence, and trigger evaluation |
| Ingest use case | `application/usecases/telemetry/` | Validates a reading, upserts the sensor, saves it |
| Ports | `application/ports/` | Contracts: `TelemetryIngestor`, `TelemetryRepository`, `SensorCatalog`, `ActivationPublisher` |
| Domain | `domain/` | Framework-free rules for readings, devices, and triggers |
| Fuzzy engine | `fuzzy/` | Fuzzy trigger evaluation |
| Timescale adapter | `adapters/outbound/timescale/` | Maps a domain reading to the storage model |
| Repositories | `repositories/` | GORM data access with organization scoping |
| Offline worker | `workers/` | Marks inactive devices offline |
| Config, auth, tenancy | `config/`, `auth/`, `tenancy/` | Configuration, sessions, organization context |

## Migration status

Telemetry ingestion already uses the domain, use case, and ports. Device,
trigger, authentication, and organization flows still use the legacy
`services` and `repositories` packages directly.
