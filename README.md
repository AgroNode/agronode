# AgroNode

AgroNode is an IoT telemetry platform for greenhouse and agriculture monitoring.

It streams sensor data from ESP32 devices through MQTT, processes and stores telemetry in Go + PostgreSQL, and visualizes it in a React dashboard.

## Screenshots

![Device overview with current readings and allowed ranges](agronode/docs/screenshots/02-overview.png)

| Zone map | Telemetry |
| --- | --- |
| ![Map with zones and devices colored by status](agronode/docs/screenshots/08-zone-map.png) | ![Live graph for each sensor](agronode/docs/screenshots/04-telemetry.png) |
| **Automation rules** | **Alarm** |
| ![Minimum and maximum limits for each sensor](agronode/docs/screenshots/06-automation.png) | ![Warning that the temperature is above its limit](agronode/docs/screenshots/03-alarm.png) |

On a phone:

<p>
  <img src="agronode/docs/screenshots/12-phone-overview.png" alt="Device overview on a phone" width="240">
  <img src="agronode/docs/screenshots/13-phone-telemetry.png" alt="Telemetry graphs on a phone" width="240">
  <img src="agronode/docs/screenshots/14-phone-map.png" alt="Zone map on a phone" width="240">
</p>

The screenshots use sample data. More are in [agronode/docs/screenshots](agronode/docs/screenshots/).

## Architecture

ESP32 -> VerneMQ (MQTT) -> Go Backend -> PostgreSQL -> React Frontend

## Repository Layout

This repository contains the project under `agronode/`.

```txt
agronode/
      firmware/
      backend/
      frontend/
      infra/
      docs/
      docker-compose.yml
```

## Core Features

- MQTT telemetry ingestion (`agronode/{deviceId}/telemetry`)
- Trigger rules per sensor with optional cross-device activation target
- REST API for historical and latest readings
- WebSocket stream for live dashboard updates (`/ws/telemetry`)
- PostgreSQL persistence with migrations
- Docker Compose full-stack development environment

## API Summary

Base URL: `http://api.agronode.localhost`

- `GET /api/health`
- `GET /api/data`
- `GET /api/data/:deviceId`
- `GET /api/latest/:deviceId`
- `GET /api/triggers/:deviceId`
- `PUT /api/triggers/:deviceId/:sensor`
- `GET /api/triggers/:deviceId/:sensor`
- `DELETE /api/triggers/:deviceId/:sensor`
- `GET /ws/telemetry` (WebSocket)

Full API details: `agronode/backend/docs/API.md`

Production deployment: `agronode/docs/PRODUCTION.md`

Connecting an ESP32 board: `agronode/firmware/esp32_dht22_publisher/README.md`

Device provisioning and MQTT access rules: `agronode/docs/DEVICE_PROVISIONING.md`

## MQTT Contract

Topic:

```txt
agronode/{deviceId}/telemetry
```

Activation command topic (backend -> device):

```txt
agronode/{targetDeviceId}/activation
```

If `targetDeviceId` is omitted in trigger configuration, backend sends activation to the same source `deviceId`.

Payload shape:

```json
{
      "deviceId": "esp32-lab",
      "sensorId": "temperature",
      "timestamp": 1715539200,
      "version": 1,
      "sensors": {
            "temperature": 24.5
      }
}
```

`sensorId` is required; messages without it are rejected. Publish one message per sensor.

See full contract in `agronode/MQTT_CONTRACT.md`.

## Quick Start

```bash
cd agronode
docker compose up --build
```

Services:

- Frontend: http://agronode.localhost
- Backend API: http://api.agronode.localhost
- Grafana: http://grafana.agronode.localhost
- Prometheus: http://prometheus.agronode.localhost
- Alertmanager: http://alertmanager.agronode.localhost
- MQTT broker: `localhost:1883` (TCP through Traefik)
- PostgreSQL and TimescaleDB: internal Docker network only

HTTP services are routed through Traefik on port `80`. To use another local
domain, set `TRAEFIK_DOMAIN` in `agronode/.env`; the service URLs use that
domain as a suffix. The frontend API base URL can be overridden with
`VITE_API_BASE_URL` and is applied when the frontend image is built.

If something does not work, see [Troubleshooting](agronode/docs/TROUBLESHOOTING.md).

## Frontend Login

Backend creates a bootstrap admin account on first startup (when `users` table is empty):

- email: `admin@agronode.local`
- password: `admin123`

Frontend routing by role:

- `admin` -> `/admin`
- `organization` -> `/org`

Backend variables for overriding login defaults:

- `FRONTEND_LOGIN_EMAIL`
- `FRONTEND_LOGIN_PASSWORD`

To create a separate organization user for `FRONTEND_ORGANIZATION_ID`, set
`ORGANIZATION_LOGIN_EMAIL` and `ORGANIZATION_LOGIN_PASSWORD` in
`agronode/.env` before starting the backend. Both are required; there is no
default organization password. The account is also created for an existing
database, and existing accounts are not modified. Remove both variables after
creation to prevent the account being recreated if it is later deleted.

## Environment (Backend)

```env
APP_PORT=8080
DB_HOST=postgres
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=agronode
MQTT_BROKER=tcp://vernemq:1883
MQTT_TOPIC=agronode/#
```
