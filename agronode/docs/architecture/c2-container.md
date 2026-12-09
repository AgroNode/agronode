# C2 – Containers

Containers are defined in [docker-compose.yml](../../docker-compose.yml).

```mermaid
flowchart TB
    operator([Operator])
    esp[/ESP32 devices/]

    subgraph agronode-net
        traefik[Traefik<br/>reverse proxy]
        frontend[Frontend<br/>React SPA]
        backend[Backend API<br/>Go, REST + WebSocket + MQTT consumer]
        mqtt[VernemQ<br/>MQTT broker]
        pg[(PostgreSQL 16<br/>relational data)]
        ts[(TimescaleDB<br/>sensor time series)]
        mcp[AgroNode MCP<br/>.NET server]
        ollama[Ollama<br/>LLM]
        obs[Prometheus, Alertmanager,<br/>Grafana, Loki, Promtail]
    end

    operator -- HTTP --> traefik
    traefik --> frontend
    traefik --> backend
    frontend -- "REST, WebSocket" --> backend
    esp -- "MQTT :1883" --> mqtt
    backend -- "subscribe / publish" --> mqtt
    backend --> pg
    backend --> ts
    backend -- chat --> ollama
    mcp -- REST --> backend
    mcp --> ollama
    obs -. "metrics, logs" .-> mqtt
    obs -. "metrics, logs" .-> backend
```

## Container catalog

| Container | Technology | Responsibility | Port |
|-----------|------------|----------------|------|
| traefik | Traefik v3 | Routes HTTP traffic | 80 |
| frontend | React, TypeScript, Vite | Dashboard: devices, telemetry, sensors, triggers | 5173 |
| backend | Go | REST and WebSocket API, MQTT ingestion, triggers, auth | 8080 |
| vernemq | VerneMQ 1.12 | MQTT broker for devices and backend | 1883 |
| postgres | PostgreSQL 16 | Devices, organizations, users, triggers, sensor metadata | 5432 |
| timescaledb | TimescaleDB (PG16) | Per-sensor telemetry hypertables | 5433 |
| agronode-mcp | .NET | MCP server exposing AgroNode data to LLM clients | stdio |
| ollama | Ollama | Local language model | 11434 |
| prometheus, alertmanager, grafana, loki, promtail | Observability stack | Metrics, alerts, dashboards, logs | 9090, 9093, 3001, 3100 |
| demo-device | Mosquitto client | Simulated publisher for demos | – |

## Key interactions

- **Telemetry:** ESP32 → VerneMQ (`agronode/{deviceId}/telemetry`) → backend →
  TimescaleDB, then broadcast to WebSocket clients.
- **Activation:** backend evaluates a trigger → publishes to
  `agronode/{targetDeviceId}/activation` → ESP32 receiver.
- **Storage split:** relational data in PostgreSQL, time series in TimescaleDB
  (see [ADR-002](decisions/ADR-002-timescaledb.md)).

See the [MQTT contract](../../MQTT_CONTRACT.md) for topics and payloads.
