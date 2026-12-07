# AgroNode Backend Architecture

The backend is written in Go and is gradually moving to a **hexagonal architecture**
(Ports and Adapters). The goal is to keep business rules independent from direct
dependencies on the database, HTTP framework, or MQTT library.

The migration is still in progress: telemetry ingestion already uses domain
models, a use case, and ports, while existing `handlers`, `services`,
`repositories`, and `mqtt` packages are still used in other flows and parts of
telemetry processing.

## Layer map

```text
                  External systems and clients
                HTTP / WebSocket       MQTT broker
                       |                    |
                 server, handlers          mqtt
                       |                    |
                       +------ services ----+
                                  |
                  application: ports and use cases
                         |               |
                  domain: models    outbound ports
                    and rules            ^
                                          |
                               adapters and repositories
                                          |
                               PostgreSQL / TimescaleDB
```

This is a simplified responsibility map, not a full dependency diagram. In the
current codebase, services still directly use some repositories and models, so
the whole backend does not yet follow a strict hexagonal structure end-to-end.

### 1. Entry point and component wiring

[`cmd/api/main.go`](../cmd/api/main.go) loads configuration, connects databases,
creates repositories, adapters, and services, then starts the MQTT client, HTTP
server, and background worker. This is where concrete implementations are wired
to ports and use cases.

### 2. Transport: HTTP, WebSocket, and MQTT

- [`server/`](../internal/server/) configures routes and middleware.
- [`handlers/`](../internal/handlers/) handles HTTP requests and WebSocket
  connections, then calls the relevant services.
- [`mqtt/`](../internal/mqtt/) receives and parses MQTT messages and sends
  commands to devices.
- [`realtime/`](../internal/realtime/) manages WebSocket connections and
  broadcasts events to clients.

### 3. Application: ports and use cases

[`application/`](../internal/application/) contains contracts and use-case flows:

- **Inbound port** describes what the application exposes to incoming adapters.
  For example,
  [`TelemetryIngestor`](../internal/application/ports/inbound/telemetry.go)
  defines telemetry ingestion called by the MQTT client.
- **Outbound port** describes what the application needs from external
  components.
  [`telemetry.go`](../internal/application/ports/outbound/telemetry.go)
  defines `TelemetryRepository` for storing readings and `SensorCatalog` for
  inserting or updating sensors. There is also
  [`ActivationPublisher`](../internal/application/ports/outbound/activation_publisher.go)
  for publishing activation commands.
- **Use case** coordinates a specific business flow. In
  [`ingest.go`](../internal/application/usecases/telemetry/ingest.go),
  telemetry ingestion validates the reading, upserts a sensor when a catalog is
  configured, and persists the reading through the repository port.

### 4. Domain: business models and rules

[`domain/`](../internal/domain/) contains rules for devices, telemetry, and
triggers without framework dependencies. For example,
[`reading.go`](../internal/domain/telemetry/reading.go) defines a reading and
validates required fields plus selected value ranges.

### 5. Services

[`services/`](../internal/services/) contains the existing application flows.
For example,
[`TelemetryService`](../internal/services/telemetry_service.go) prepares and
processes telemetry, calls the new use case when configured, publishes data to
clients, and evaluates triggers. Services for devices, organizations, and
authentication are also located in this directory.

### 6. Adapters, repositories, and databases

- [`adapters/outbound/timescale/`](../internal/adapters/outbound/timescale/)
  implements the telemetry repository port and maps a domain reading into the
  existing persistence model.
- [`repositories/`](../internal/repositories/) contains interfaces and GORM
  implementations for data access. The existing sensor repository satisfies the
  `SensorCatalog` port.
- [`database/`](../internal/database/) contains connection setup and migrations
  for PostgreSQL and TimescaleDB. PostgreSQL stores relational data, while
  TimescaleDB stores time-series readings.
- [`models/`](../internal/models/) contains existing data models used by
  services, handlers, and repositories.

### 7. Supporting components

- [`config/`](../internal/config/) — configuration and logging.
- [`auth/`](../internal/auth/) — passwords and sessions.
- [`tenancy/`](../internal/tenancy/) — organization context.
- [`fuzzy/`](../internal/fuzzy/) — fuzzy logic.
- [`workers/`](../internal/workers/) — background jobs, including inactive
  device detection.

## Example: telemetry ingestion flow

```text
ESP32 -> MQTT broker -> mqtt/ -> TelemetryService.IngestTelemetry
    -> ProcessTelemetry -> Ingest.Execute
       -> domain Reading model validation
       -> SensorCatalog.Upsert -> GORM sensor repository
       -> TelemetryRepository.SaveTelemetry -> Timescale adapter
          -> GORM telemetry repository -> TimescaleDB
    -> realtime publish and trigger evaluation
    -> metadata, presence, and discovered-sensor updates
```

After a successful save, the service can publish the reading through the
realtime hub and evaluate triggers. Metadata, presence, and discovered-sensor
updates depend on configured components. The MQTT client may also register the
device before forwarding telemetry.

**Important distinction:** a port is an interface, while an adapter or
repository is a concrete implementation. This lets a use case depend on
contracts, without direct knowledge of TimescaleDB or GORM internals.

For more details, see the [technical design](DESIGN.md) and
[backend overview](../README.md).
