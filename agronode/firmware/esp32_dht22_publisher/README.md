# ESP32 DHT Publisher

Firmware for an ESP32 with a DHT sensor. On first boot the board registers itself with a one-time token, then sends temperature and humidity over TLS-encrypted MQTT.

It needs a server running with `docker-compose.secure.yml` (see [PRODUCTION.md](../../docs/PRODUCTION.md)). It does not work with the plain local stack, which has no HTTPS or MQTT over TLS.

## What you need

- ESP32 board and a DHT11 sensor. For a DHT22, change `DHT_TYPE` in the sketch.
- WiFi with internet access. The board gets the time over NTP, which it needs to check certificates.
- `arduino-cli` with the `esp32:esp32` core and these libraries:

```bash
arduino-cli core install esp32:esp32
arduino-cli lib install "DHT sensor library" "PubSubClient"
```

| Pin | Use |
|---|---|
| GPIO 4 | DHT data, with a 10k pull-up resistor |
| GPIO 2 | Activation output: HIGH for 5 seconds after an activation command |

## Connect a new board

### 1. Get a provisioning token

Each board needs its own token. It works once and expires after 24 hours by default (7 days at most).

```bash
API=https://api.example.com
SESSION=$(curl -s $API/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@example.com","password":"..."}' | jq -r .token)

curl -s $API/api/devices/provisioning-tokens -H "Authorization: Bearer $SESSION" \
  -H 'Content-Type: application/json' -d '{"organizationId":1}'
```

Copy `provisioningToken` from the response. It is shown only once. The board will belong to the organization you give here.

### 2. Fill in `secrets.h`

```bash
cd agronode/firmware/esp32_dht22_publisher
cp secrets.example.h secrets.h
```

| Setting | Value |
|---|---|
| `WIFI_SSID`, `WIFI_PASSWORD` | Your WiFi |
| `MQTT_HOST` | Broker host name, exactly as in the broker certificate |
| `MQTT_PORT` | `8883` |
| `REGISTER_URL` | `https://api.<domain>/api/v1/devices/register` |
| `PROVISIONING_TOKEN` | Token from step 1 |
| `ROOT_CA_PEM` | Root CA of the API and of the broker |

With the setup in `PRODUCTION.md`, the API uses Let's Encrypt and the broker uses your own CA. Paste both root certificates into `ROOT_CA_PEM`, one after the other: the Let's Encrypt root and `infra/vernemq/certs/ca.crt`.

`secrets.h` is ignored by git. Never commit it.

### 3. Upload and watch the console

```bash
arduino-cli compile --fqbn esp32:esp32:esp32 .
arduino-cli upload -p /dev/ttyUSB0 --fqbn esp32:esp32:esp32 .
arduino-cli monitor -p /dev/ttyUSB0 -c baudrate=115200
```

A successful first boot prints, among other lines:

```txt
Registration HTTP status: 201
Registration OK, credentials stored
DEVICE_ID: 6ee0db96-89a2-4815-a483-a8db808b8663
MQTT connected
Subscribe activation topic: OK
Publish: OK
```

The device then appears as `online` in the dashboard.

### 4. Remove the token

Set `PROVISIONING_TOKEN` back to `""` and upload again. The credentials are in the board's flash memory and survive a normal upload. Do not use "Erase All Flash", which deletes them.

## When something goes wrong

If registration cannot finish safely, the board enters recovery mode. It stops, and repeats the reason on the console every 30 seconds:

| Message | What to do |
|---|---|
| `no provisioning token configured` | Set the token and upload again, or use `PROVISION` for an existing device |
| `clock not synchronized` | Check internet access and that NTP (UDP 123) is allowed, then restart the board |
| `registration refused` | See the HTTP status printed above the message (next table) |
| `hardware already registered` | Restore access (next section) |
| `registration outcome unknown` | The server may have created the device. Restore access (next section) |
| `a previous registration or credential update did not complete` | Same as above |
| `credentials could not be stored` | Same as above |
| `stored credentials are missing or corrupted` | Same as above |

| HTTP status | Meaning |
|---|---|
| `-1` | No connection: wrong URL, or `ROOT_CA_PEM` does not match the API certificate |
| `400` | Invalid request |
| `401` | Token is wrong, expired or already used. Issue a new one |
| `403` | `REGISTER_URL` is not HTTPS |
| `429` | Too many attempts from this address. Wait a minute and restart the board |

Other messages:

- `MQTT connect failed, state=-2`: the broker is unreachable or its certificate is not trusted. Check `MQTT_HOST`, port 8883 and `ROOT_CA_PEM`.
- `Broker refused credentials`: the password was changed, or the device is disabled or revoked. The board tries again every 5 minutes.
- `DHT read failed`: check the wiring, GPIO pin and pull-up resistor.

### Restore access

Use this when the server already knows the board, but the board has no working password.

1. Find its `deviceId`: in `GET /api/devices`, look for the `hardwareId` that matches the board's MAC address (printed by `arduino-cli upload`). If no device matches, nothing was created: send `ERASE`, then register with a new token.
2. Create a new password. The old one stops working immediately:

   ```bash
   curl -s -X POST $API/api/devices/<deviceId>/credentials/rotate -H "Authorization: Bearer $SESSION"
   ```

3. Type this in the serial console and press Enter. The board saves the credentials and restarts.

   ```txt
   PROVISION <deviceId> <password>
   ```

Do the same to move a device from the old firmware and keep its id and history. Leave `PROVISIONING_TOKEN` empty, otherwise the board registers as a new device.

### Serial commands

They also work while the board waits for WiFi and in recovery mode. During registration or a connection attempt the board may answer a few seconds later.

| Command | Effect |
|---|---|
| `PROVISION <deviceId> <password>` | Saves the credentials and restarts |
| `ERASE` | Deletes the saved credentials. A board the server already knows cannot register again; use `PROVISION` |

## What it sends and receives

| Topic | Direction | Content |
|---|---|---|
| `agronode/{deviceId}/telemetry` | sends | `dht11-temp` and `dht11-humidity`, every 5 seconds, one message per sensor |
| `agronode/{deviceId}/status` | sends | Online flag, signal strength, firmware version, uptime |
| `agronode/{deviceId}/activation` | receives | Activation commands and pause/resume of telemetry |

Message formats are in [MQTT_CONTRACT.md](../../MQTT_CONTRACT.md). How provisioning works on the server is in [DEVICE_PROVISIONING.md](../../docs/DEVICE_PROVISIONING.md).
