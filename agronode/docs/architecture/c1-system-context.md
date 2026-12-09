# C1 – System Context

AgroNode is an IoT platform for greenhouse and agriculture monitoring. It
collects sensor telemetry from ESP32 devices, evaluates thresholds, triggers
actuators, and shows live and historical data in a dashboard.

```mermaid
flowchart LR
    operator([Operator / Farmer])
    admin([Administrator])
    publisher[/ESP32 publisher<br/>DHT sensors/]
    receiver[/ESP32 receiver<br/>pump, relay/]
    agronode[AgroNode<br/>Monitoring and control platform]
    llm[(Ollama<br/>local LLM)]

    publisher -- "MQTT telemetry, status, register" --> agronode
    agronode -- "MQTT activation commands" --> receiver
    operator -- "Dashboard (HTTPS)" --> agronode
    admin -- "Grafana, admin chat" --> agronode
    agronode -- "Chat prompts" --> llm
```

## Actors and external systems

| Name | Type | Interaction |
|------|------|-------------|
| Operator | Person | Views devices, telemetry charts, and configures triggers |
| Administrator | Person | Monitors infrastructure (Grafana, alerts) and uses the admin chat |
| ESP32 publisher | Device | Publishes per-sensor telemetry, status, and registration over MQTT |
| ESP32 receiver | Device | Subscribes to activation commands and drives an output pin |
| Ollama | External service | Local LLM used by the admin chat and MCP server |

## Scope

In scope: device registration, telemetry ingestion and storage, trigger
evaluation (including fuzzy triggers), real-time broadcasting, dashboards,
and monitoring.

Out of scope: firmware over-the-air updates and cloud-hosted SaaS operation.
