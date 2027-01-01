# Secure Device Provisioning (Phase 2)

## Lifecycle
1. Admin issues a one-time token: `POST /api/devices/provisioning-tokens` (session-authenticated; org users are scoped to their org).
   Body: `{"organizationId": 1, "assetUnitId": 5, "ttlHours": 24}`; only `organizationId` is required, and only for an admin without a selected organization. The plaintext token is shown once; only its SHA-256 hash is stored.
2. ESP32 calls `POST /api/v1/devices/register` over HTTPS with `{"hardwareId","provisioningToken"}`.
   The token is consumed atomically and the device is created (`lifecycle_status=active`) with a server UUID `deviceId`, MQTT username/clientId (= deviceId) and a random password (bcrypt-hashed server-side).
   The 201 response contains the password once. Codes: 400 validation, 401 invalid/expired/used token, 403 non-HTTPS, 409 hardware already registered, 429 rate limit.
3. Firmware stores credentials in NVS and connects to VerneMQ over TLS (8883). Later boots/reconnects never call register.

## Lost response / lost credentials
Registration is never repeated automatically. The firmware marks NVS `REGISTERING` before the call; an ambiguous outcome puts it in RECOVERY mode.
An admin recovers it with `POST /api/devices/:deviceId/credentials/rotate` (returns a new password once), then on the device serial console: `PROVISION <deviceId> <password>`; `ERASE` clears NVS.

## Existing devices
Devices from before provisioning have no credentials and cannot connect to the secure broker. To keep a device's id and history:
1. Flash the current firmware with `PROVISIONING_TOKEN` empty, so that it does not register as a new device.
2. Call `POST /api/devices/:deviceId/credentials/rotate`.
3. On the serial console: `PROVISION <deviceId> <password>`. The id may contain letters, digits, `-`, `_` and `.`, up to 63 characters.

The `esp32_dht22_publisher` sketch is the only firmware here that supports TLS and credentials. A simulated device for the secure broker is described in [DEMO_DEVICE.md](DEMO_DEVICE.md).

## Issue a token with curl
```bash
API=https://api.example.com
SESSION=$(curl -s $API/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@example.com","password":"..."}' | jq -r .token)
curl -s $API/api/devices/provisioning-tokens -H "Authorization: Bearer $SESSION" \
  -H 'Content-Type: application/json' -d '{"organizationId":1,"ttlHours":24}'
```

## Disable / revoke
`PATCH /api/devices/:deviceId/lifecycle` with `{"status":"disabled|revoked|active"}` (revoked is terminal: the hardware ID stays taken, so the same board cannot register again; use `disabled` for a temporary block).
New connects/publishes are denied immediately (no auth cache). Existing sessions persist until disconnect: `vmq-admin session disconnect client-id=<deviceId>`.

## Broker auth and ACL
VerneMQ 1.12.3 `vmq_webhooks` call the backend internal listener (`VERNEMQ_WEBHOOK_ADDR`): `/vernemq/auth_on_register`, `auth_on_publish`, `auth_on_subscribe`. `vmq_acl` and anonymous access are off in `docker-compose.secure.yml`. Failures deny (fail closed). MQTT 5 is denied (no `_m5` hooks).

| Principal | Publish | Subscribe |
|---|---|---|
| device | `agronode/{ownDeviceId}/telemetry`, `/status` | `agronode/{ownDeviceId}/activation` (no wildcards) |
| backend account | `agronode/...` | `agronode/...` |

Ownership/organization are derived from the DB row, never from topic or payload.

## Configuration
See `.env.example`: `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_CA_FILE`, `VERNEMQ_WEBHOOK_ADDR`, `DEVICE_REGISTRATION_REQUIRE_HTTPS`, `DEVICE_REGISTRATION_RATE_LIMIT_PER_MIN`, `TRUSTED_PROXIES`.

`TRUSTED_PROXIES` lists the addresses or CIDRs of the TLS terminator. `X-Forwarded-Proto` and `X-Forwarded-For` are ignored from any other peer. Compose defaults to the private ranges, because Traefik gets a dynamic address on the Docker network. Without Compose the default is empty: set it, or registration behind a proxy returns `403`.

Broker certificates and startup: see [PRODUCTION.md](PRODUCTION.md).

## Migration
Migrations 000025 and 000026 are applied automatically at backend start (embedded list in `internal/database/migrate.go`). Manual rollback SQL: `000025_secure_device_provisioning.down.sql`. Legacy devices become `pending` with no credentials.

## ESP32
Setup, serial commands and troubleshooting: [firmware README](../firmware/esp32_dht22_publisher/README.md).
Reconnects use bounded backoff (1s to 60s, 5 min if credentials are refused) and never erase credentials.

## Tests
`cd backend && go test ./...`
