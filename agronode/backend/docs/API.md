# AgroNode API Documentation

Base URL: `http://api.agronode.localhost`

Organization scoping:

- `admin` role can access all organizations and devices. Optional `X-Organization-ID` (or `organizationId` query) can scope requests to one organization.
- `organization` role is automatically scoped to its own organization.

---

## Health

### GET /api/health

Response:

```json
{
  "status": "ok"
}
```

---

## Organizations

### GET /api/organizations

Returns organizations visible to the authenticated user.

- `admin`: returns all organizations
- `organization`: returns only your organization

Response: `200 OK`

```json
[
  {
    "id": 1,
    "name": "AgroNode",
    "slug": "default",
    "createdAt": "2026-06-01T11:00:00Z",
    "updatedAt": "2026-06-01T11:00:00Z"
  }
]
```

Possible errors:

- `500` for server errors

---

## Administration

These routes require the role `admin`; other accounts get `403`. They cover all organizations and ignore `X-Organization-ID`.

| Route | Body | Response |
|---|---|---|
| `GET /api/admin/organizations` | | `200` with `id`, `name`, `deviceCount`, `userCount` |
| `POST /api/admin/organizations` | `{ "name": "Farm" }` | `201` with the organization |
| `PATCH /api/admin/organizations/:id` | `{ "name": "Farm" }` | `204` |
| `DELETE /api/admin/organizations/:id` | | `204` |
| `GET /api/admin/organizations/:id/users` | | `200` with `id`, `email`, `role`, `createdAt` |
| `POST /api/admin/organizations/:id/users` | `{ "email": "user@example.com", "password": "..." }` | `201` with the account, role `organization` |
| `PUT /api/admin/users/:id/password` | `{ "password": "..." }` | `204` |
| `DELETE /api/admin/users/:id` | | `204` |
| `PUT /api/admin/devices/:deviceId/organization` | `{ "organizationId": 2 }` | `204` |
| `POST /api/admin/organizations/:id/farms` | `{ "name": "Home farm" }` | `201` with `id`, `name` |
| `POST /api/admin/farms/:id/fields` | `{ "name": "Greenhouse 1" }` | `201` with `id`, `name` |
| `POST /api/admin/fields/:id/zones` | `{ "name": "Zone A" }` | `201` with `id`, `name` |
| `PATCH /api/admin/farms/:id`, `/fields/:id`, `/zones/:id` | `{ "name": "New name" }` | `204` |
| `DELETE /api/admin/farms/:id`, `/fields/:id`, `/zones/:id` | | `204` |
| `PUT /api/admin/devices/:deviceId/zone` | `{ "zoneId": 5 }`, or `null` for no zone | `204` |
| `PUT /api/admin/zones/:id/boundary` | `{ "boundary": [[44.1, 18.1], [44.1, 18.2], [44.2, 18.2]] }`, or `null` to take it off the map | `204` |

- A password has at least 8 characters and at most 72 bytes.
- Deleting an account or changing its password ends its sessions immediately.
- Administrator accounts cannot be changed or deleted here (`404`).
- Moving a device also moves its past readings and its own limits, and clears its zone.
- A zone accepts only devices of its own organization (`404` otherwise).
- A name is unique at its level: farms in an organization, fields in a farm, zones in a field.
- A boundary lists the corners of a zone in order as `[latitude, longitude]`, 3 to 200 of them (`400` otherwise).
- A farm, field or zone can be deleted only while nothing is inside it.

Possible errors:

- `400` for invalid input
- `404` when the organization, account, device, farm, field or zone does not exist
- `409` when the name or email is taken, the organization still has devices, accounts or farms, the location is not empty, or a rule links the device with another device

---

## Locations

### GET /api/locations

Returns farms with their fields (or greenhouses) and zones, sorted by name. An organization account gets only its own; an administrator gets all, or those of `X-Organization-ID`. The `zoneId` of a device points to a zone here. `boundary` holds the corners of a zone as `[latitude, longitude]` and is left out until it is drawn.

Response: `200 OK`

```json
[
  {
    "id": 1,
    "organizationId": 1,
    "name": "Home farm",
    "fields": [
      { "id": 1, "name": "Greenhouse 1", "zones": [{ "id": 5, "name": "Zone A", "boundary": [[44.1, 18.1], [44.1, 18.2], [44.2, 18.2]] }] }
    ]
  }
]
```

---

## Overview

### GET /api/overview

Returns every device in scope with the last value and the limits of each sensor, sorted by `deviceId`. `gps` is the last position the device sent. `zoneId`, `gps`, `min` and `max` are left out when not set, `value` and `at` before the first reading.

Response: `200 OK`

```json
[
  {
    "deviceId": "esp32-lab",
    "zoneId": 5,
    "status": "online",
    "gps": { "lat": 44.15, "lon": 18.15 },
    "sensors": [
      { "sensorId": "temperature", "value": 24.5, "at": "2026-06-01T12:00:00Z", "min": 18, "max": 30 }
    ]
  }
]
```

---

## Devices

### GET /api/devices

Returns a paginated list of devices.

Query params:

- `page` (optional, default `1`)
- `limit` (optional, default `20`, max `100`)
- `status` (optional: `unknown`, `online`, `offline`)
- `search` (optional, searches `deviceId` and `firmwareVersion`)
- `tags` (optional, comma-separated tag filter)

Example:

```
GET /api/devices?page=1&limit=10&status=online&search=lab&tags=greenhouse,live
```

Response: `200 OK`

```json
[
  {
    "id": 1,
    "deviceId": "esp32-lab",
    "deviceType": "publisher",
    "status": "online",
    "firmwareVersion": "v1.2.3",
    "metadata": {
      "battery": 87.5,
      "signalStrength": -61,
      "hardware": {
        "model": "ESP32",
        "rev": "1"
      }
    },
    "tags": ["greenhouse", "live"],
    "lastSeen": "2026-06-01T12:00:00Z",
    "createdAt": "2026-06-01T11:55:00Z",
    "updatedAt": "2026-06-01T12:00:00Z"
  }
]
```

Possible errors:

- `400` for invalid `page`, `limit`, `status`, or `search`
- `500` for server errors

---

### GET /api/devices/:deviceId

Returns device details.

Example:

```
GET /api/devices/esp32-lab
```

Response: `200 OK`

```json
{
  "id": 1,
  "deviceId": "esp32-lab",
  "deviceType": "publisher",
  "status": "online",
  "firmwareVersion": "v1.2.3",
  "metadata": {
    "battery": 87.5,
    "signalStrength": -61,
    "hardware": {
      "model": "ESP32",
      "rev": "1"
    }
  },
  "tags": ["greenhouse"],
  "lastSeen": "2026-06-01T12:00:00Z",
  "createdAt": "2026-06-01T11:55:00Z",
  "updatedAt": "2026-06-01T12:00:00Z"
}
```

Possible errors:

- `404` if device not found
- `500` for server errors

---

### POST /api/devices/register

Registers a new device or updates an existing one (idempotent).

Request body:

```json
{
  "deviceId": "esp32-lab",
  "hardwareId": "AA:BB:CC:DD:EE:FF",
  "deviceType": "publisher",
  "firmwareVersion": "v1.2.3",
  "metadata": {
    "battery": 87.5,
    "signalStrength": -61,
    "hardware": {
      "model": "ESP32",
      "board": "devkit"
    }
  },
  "apiKey": "optional-api-key",
  "provisioningToken": "optional-provisioning-token",
  "tags": ["greenhouse", "live"]
}
```

Response: `200 OK`

```json
{
  "id": 1,
  "deviceId": "esp32-lab",
  "hardwareId": "AABBCCDDEEFF",
  "deviceType": "publisher",
  "status": "unknown",
  "firmwareVersion": "v1.2.3",
  "metadata": {
    "battery": 87.5,
    "signalStrength": -61,
    "hardware": {
      "model": "ESP32",
      "board": "devkit"
    }
  },
  "tags": ["greenhouse", "live"],
  "createdAt": "2026-06-01T11:55:00Z",
  "updatedAt": "2026-06-01T11:55:00Z"
}
```

Notes:

- `hardwareId` is required: the ESP32 factory MAC address. Accepted as `AABBCCDDEEFF`, `AA:BB:CC:DD:EE:FF` or `AA-BB-CC-DD-EE-FF` (case-insensitive) and always stored and returned as 12 uppercase hex characters. All-zero and all-FF addresses are rejected.
- `hardwareId` is an identifier only, not a credential; it does not prove device ownership.
- A device's `hardwareId` is set once. Re-registering with the same value is idempotent; a different value is rejected with `409` and never overwrites the stored one.
- `deviceType` is optional (defaults to `publisher`)
- Only non-empty fields update existing device
- Device status starts as `unknown` until first telemetry
- Devices auto-registered over MQTT have no `hardwareId` until they register through this endpoint

Possible errors:

- `400` for invalid device ID, hardware ID or metadata
- `404` if the device belongs to another organization
- `409` if the hardware ID is already used by another device, or the device is already registered with a different hardware ID
- `500` for server errors

---

### GET /api/devices/:deviceId/sensors

Lists all sensors for a device.

Example:

```
GET /api/devices/esp32-lab/sensors
```

Response: `200 OK`

```json
[
  {
    "id": 1,
    "deviceId": "esp32-lab",
    "sensorId": "dht11-temp",
    "createdAt": "2026-06-01T11:55:00Z",
    "updatedAt": "2026-06-01T12:00:00Z"
  },
  {
    "id": 2,
    "deviceId": "esp32-lab",
    "sensorId": "dht11-humidity",
    "createdAt": "2026-06-01T11:55:00Z",
    "updatedAt": "2026-06-01T12:00:00Z"
  }
]
```

---

## Telemetry

### GET /api/data

Returns all telemetry readings (paginated).

Query params:

- `page` (optional)
- `limit` (optional)
- `deviceId` (optional, filter by device)
- `sensorId` (optional, filter by sensor)

Example:

```
GET /api/data?deviceId=esp32-lab&sensorId=dht11-temp
```

Response: `200 OK`

```json
[
  {
    "deviceId": "esp32-lab",
    "sensorId": "dht11-temp",
    "temperature": 24.5,
    "humidity": 60,
    "sensors": {
      "dht11-temp": 24.5,
      "dht11-humidity": 60
    },
    "createdAt": "2026-05-14T12:00:00Z"
  }
]
```

---

### GET /api/data/:deviceId

Returns telemetry history for one device.

Examples:

```
GET /api/data/esp32-lab
GET /api/data/Plastenik-1
GET /api/data/device-1?limit=100
```

Query params:

- `limit` (optional, positive integer; newest readings only, no limit by default)
- `startDate` (optional, RFC 3339)
- `endDate` (optional, RFC 3339)
- `period` (optional: `hour`, `day`, `week`, `month`, `year` or `custom`; the named periods ignore the dates)

Response: `200 OK`

```json
[
  {
    "deviceId": "esp32-lab",
    "sensorId": "dht11-temp",
    "sensors": {
      "dht11-temp": 24.5,
      "dht11-humidity": 60
    },
    "createdAt": "2026-05-14T12:00:00Z"
  }
]
```

Sorted by descending `createdAt`.

Possible errors:

- `400` for invalid `deviceId` or query params
- `500` for server errors

---

### GET /api/data/:deviceId/aggregate

Returns min/max/avg per sensor, grouped into time buckets.

Query params: `period`, `startDate`, `endDate` (same as above) and optional
`bucket` (`minute`, `5m`, `15m`, `hour`, `day`; default depends on `period`).

Response: `200 OK`

```json
{
  "deviceId": "esp32-lab",
  "bucket": "15m",
  "buckets": [
    { "time": "2026-05-14T12:00:00Z", "sensors": { "dht11-temp": { "min": 24, "max": 25, "avg": 24.5, "count": 9 } } }
  ],
  "summary": { "dht11-temp": { "min": 20, "max": 28, "avg": 24, "count": 96 } }
}
```

---

### GET /api/data/:deviceId/trigger-events

Returns trigger executions (activations) where the device was the source or target, ordered by time.
Query params: `period`, `startDate`, `endDate`.

Response: `200 OK`

```json
[
  {
    "ruleId": "min-threshold",
    "deviceId": "pump-1",
    "sourceDeviceId": "esp32-lab",
    "sensorId": "dht11-temp",
    "status": "succeeded",
    "reason": "source_device=esp32-lab sensor=dht11-temp limit=min value=18.0000 threshold=20.0000",
    "triggeredAt": "2026-05-14T12:00:00Z"
  }
]
```

`status` is one of:

- `succeeded`: the broker acknowledged the command
- `failed`: the command was not sent
- `unknown`: the command was sent but not acknowledged, so the device may still have received it. It changes to `succeeded` if the acknowledgement arrives later

---

### GET /api/data/:deviceId/:sensorId

Returns telemetry history for a specific sensor on a device.

Example:

```
GET /api/data/esp32-lab/dht11-temp
GET /api/data/esp32-lab/dht11-temp?limit=500&startDate=2026-06-01T00:00:00Z
```

Query params:

- `limit` (optional, positive integer; newest readings only, no limit by default)
- `startDate` (optional, RFC 3339)
- `endDate` (optional, RFC 3339)
- `period` (optional: `hour`, `day`, `week`, `month`, `year` or `custom`; the named periods ignore the dates)

Response: `200 OK`

```json
[
  {
    "deviceId": "esp32-lab",
    "sensorId": "dht11-temp",
    "sensors": {
      "dht11-temp": 24.5
    },
    "createdAt": "2026-05-14T12:00:00Z"
  }
]
```

---

### GET /api/latest/:deviceId

Returns latest telemetry record for one device (all sensors).

Example:

```
GET /api/latest/esp32-lab
```

Response: `200 OK`

```json
{
  "deviceId": "esp32-lab",
  "sensorId": "dht11-temp",
  "sensors": {
    "dht11-temp": 24.5,
    "dht11-humidity": 60
  },
  "createdAt": "2026-06-01T12:00:00Z"
}
```

Possible errors:

- `404` if device has no readings yet
- `500` for server errors

---

## Triggers

### GET /api/triggers/:deviceId

Lists all triggers for a device.

Example:

```
GET /api/triggers/esp32-lab
```

Response: `200 OK`

```json
{
  "deviceId": "esp32-lab",
  "triggers": [
    {
      "sensorId": "dht11-temp",
      "min": 15.0,
      "max": 30.0,
      "targetDeviceId": "pump-node-1"
    },
    {
      "sensorId": "dht11-humidity",
      "min": 30.0,
      "targetDeviceId": "esp32-lab"
    }
  ]
}
```

---

### GET /api/triggers/:deviceId/:sensorId

Returns specific trigger for a sensor.

Example:

```
GET /api/triggers/esp32-lab/dht11-temp
```

Response: `200 OK`

```json
{
  "sensorId": "dht11-temp",
  "min": 15.0,
  "max": 30.0,
  "targetDeviceId": "pump-node-1"
}
```

Possible errors:

- `404` if trigger not found
- `500` for server errors

---

### POST /api/triggers/:deviceId/:sensorId

Creates or updates a trigger.

Request body:

```json
{
  "min": 15.0,
  "max": 30.0,
  "targetDeviceId": "pump-node-1"
}
```

Response: `200 OK`

```json
{
  "sensorId": "dht11-temp",
  "min": 15.0,
  "max": 30.0,
  "targetDeviceId": "pump-node-1"
}
```

Notes:

- At least one of `min` or `max` is required
- `targetDeviceId` is optional (defaults to source device)
- Activation command is published to target device when threshold crossed

Possible errors:

- `400` if validation fails (invalid thresholds, etc.)
- `500` for server errors

---

### DELETE /api/triggers/:deviceId/:sensorId

Removes a trigger.

Example:

```
DELETE /api/triggers/esp32-lab/dht11-temp
```

Response: `204 No Content`

Possible errors:

- `404` if trigger not found
- `500` for server errors

---

## WebSocket

`GET /ws/telemetry` streams telemetry readings and `GET /ws/devices` streams
device status events. Both require a valid session token, supplied by browsers
as the `token` query parameter. Use TLS and redact tokens from proxy and access
logs.

Organization users receive only events from devices belonging to the
organization in their signed session; a client-supplied scope cannot override
it. Admins may select `organizationId` as a query parameter or use the
`X-Organization-ID` header; without a scope they receive all events.
Scoped streams exclude unknown or unassigned devices. Ownership is checked
before delivery, and the connection closes on a lookup error or session expiry.

Telemetry message:

```json
{
  "deviceId": "esp32-lab",
  "sensorId": "dht11-temp",
  "sensors": {
    "dht11-temp": 24.5,
    "dht11-humidity": 60
  },
  "createdAt": "2026-06-01T12:00:00Z"
}
```

Device status message:

```json
{
  "deviceId": "esp32-lab",
  "oldStatus": "unknown",
  "newStatus": "online",
  "eventType": "device.online",
  "timestamp": "2026-06-01T12:00:00Z"
}
```

---

## Headers

All requests should include:

```
Authorization: Bearer <session_token>
Content-Type: application/json
```

Optional for admin role:

```
X-Organization-ID: <organization_id>
```

---

## Error Responses

Standard error response format:

```json
{
  "error": "error message"
}
```

Status codes:

- `200` OK
- `204` No Content
- `400` Bad Request (validation error)
- `401` Unauthorized (missing auth)
- `404` Not Found
- `500` Internal Server Error
  "humidity": 60,
  "sensors": {
    "temperature": 24.5,
    "humidity": 60,
    "battery": 87
  },
  "createdAt": "2026-05-14T12:00:00Z"
}
```

Possible errors:

- `400` for invalid `deviceId`
- `404` when no telemetry exists for `deviceId`
- `500` for server errors

## Triggers

### GET /api/triggers/:deviceId

Returns all configured triggers for a device.

Response:

```json
{
  "deviceId": "esp32-lab",
  "triggers": [
    {
      "sensor": "temperature",
      "min": 18,
      "max": 30,
      "targetDeviceId": "pump-node-1"
    },
    {
      "sensor": "humidity",
      "min": 40,
      "max": 80
    }
  ]
}
```

If no triggers are configured, `triggers` is an empty array.

Possible errors:

- `400` for invalid `deviceId`
- `500` for server errors

### PUT /api/triggers/:deviceId/:sensor

Sets min and/or max trigger for one sensor on one device.

Request body:

```json
{
  "min": 18,
  "max": 30,
  "targetDeviceId": "pump-node-1"
}
```

At least one of `min` or `max` is required.

`targetDeviceId` is optional. If omitted, activation is sent to the same `deviceId` from the route.

Response:

```json
{
  "deviceId": "esp32-lab",
  "sensor": "humidity",
  "min": 40,
  "max": 80,
  "targetDeviceId": "pump-node-1"
}
```

Possible errors:

- `400` for invalid thresholds or `deviceId`
- `500` for server errors

### GET /api/triggers/:deviceId/:sensor

Returns configured min/max trigger for one device sensor.

Response:

```json
{
  "deviceId": "esp32-lab",
  "sensor": "humidity",
  "min": 40,
  "max": 80,
  "targetDeviceId": "pump-node-1"
}
```

Possible errors:

- `400` for invalid `deviceId`
- `500` for server errors

If no trigger is configured yet, response is still `200` with only `deviceId` and `sensor`.

### DELETE /api/triggers/:deviceId/:sensor

Deletes a configured trigger for one device sensor.

Response:

- `204 No Content` when trigger is deleted

Possible errors:

- `400` for invalid `deviceId` or `sensor`
- `404` when trigger does not exist
- `500` for server errors

## Fuzzy membership function types

A membership function or condition without `sensor` uses the sensor of the trigger.

Fuzzy triggers accept these `membershipFunctions[].type` values:

| Type | Parameters | Rules |
|------|------------|-------|
| `triangle` | `[a, b, c]` | `a <= b <= c` |
| `trapezoid` | `[a, b, c, d]` | `a <= b <= c <= d` |
| `left_shoulder` | `[a, b]` | `a < b`; degree 1 up to `a`, falls linearly to 0 at `b` |
| `right_shoulder` | `[a, b]` | `a < b`; degree 0 up to `a`, rises linearly to 1 at `b` |
| `gaussian` | `[mean, sigma]` | `sigma > 0` |
| `bell` | `[width, slope, center]` | `width > 0`, `slope > 0`; `1 / (1 + abs((x-center)/width)^(2*slope))` |
| `sigmoid` | `[center, slope]` | `slope != 0`; negative slope gives a falling curve |

## Device provisioning

A board registers with a one-time token and gets its own MQTT credentials. Background: [DEVICE_PROVISIONING.md](../../docs/DEVICE_PROVISIONING.md). Steps for a real board: [firmware README](../../firmware/esp32_dht22_publisher/README.md).

All routes except `POST /api/v1/devices/register` need a session. Tokens and passwords are returned only once.

### POST /api/devices/provisioning-tokens

Issues a one-time token.

Request body:

```json
{
  "organizationId": 1,
  "assetUnitId": 5,
  "ttlHours": 24
}
```

- `organizationId` is required only for an admin without a selected organization
- `assetUnitId` is optional and must belong to the organization
- `ttlHours` is optional: 24 by default, 168 at most

Response: `201 Created`

```json
{
  "provisioningToken": "<token>",
  "expiresAt": "2026-06-02T12:00:00Z",
  "organizationId": 1,
  "assetUnitId": 5
}
```

Possible errors:

- `400` for a missing organization, a `ttlHours` outside 0-168, or an `assetUnitId` from another organization
- `403` when the token is for an organization other than the caller's

### POST /api/v1/devices/register

Called by the board, without a session. Requires HTTPS and is limited to 10 attempts per minute per IP address (`DEVICE_REGISTRATION_RATE_LIMIT_PER_MIN`).

Request body:

```json
{
  "hardwareId": "AA:BB:CC:DD:EE:FF",
  "provisioningToken": "<token>"
}
```

Response: `201 Created`

```json
{
  "deviceId": "6ee0db96-89a2-4815-a483-a8db808b8663",
  "hardwareId": "AABBCCDDEEFF",
  "organizationId": 1,
  "assetUnitId": 5,
  "mqtt": {
    "username": "6ee0db96-89a2-4815-a483-a8db808b8663",
    "clientId": "6ee0db96-89a2-4815-a483-a8db808b8663",
    "password": "<password>"
  }
}
```

The MQTT client must use `clientId` as its client ID; the broker rejects any other.

Possible errors:

- `400` for an invalid `hardwareId` or request body
- `401` when the token is unknown, expired or already used
- `403` when the request is not HTTPS, or the proxy that terminated TLS is not in `TRUSTED_PROXIES`
- `409` when the hardware ID is already registered; the token stays valid
- `413` when the request body is larger than 4 KB
- `429` for too many attempts

### POST /api/devices/:deviceId/credentials/rotate

Creates a new MQTT password and activates a `pending` device. The old password stops working immediately.

Response: `200 OK` with `deviceId` and the same `mqtt` object as above.

Possible errors:

- `404` when the device does not exist, belongs to another organization, or is `disabled` or `revoked`

### PATCH /api/devices/:deviceId/lifecycle

Request body:

```json
{ "status": "disabled" }
```

| Status | Effect |
|---|---|
| `active` | Device may connect. It must already have credentials |
| `disabled` | Device may not connect until it is set to `active` again |
| `revoked` | Permanent. The same board cannot register again |

A device that is already connected can no longer publish, but stays connected until its session ends.

Response: `200 OK` with `deviceId` and `lifecycleStatus`.

Possible errors:

- `400` for an unknown status
- `404` when the device does not exist, belongs to another organization, is `revoked`, or has no credentials and the status is `active`
