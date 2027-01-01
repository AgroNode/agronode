# Demo Device

A simulated board for trying AgroNode without hardware. It behaves like the real firmware: it registers once with a one-time code, logs in to the broker with its own password over TLS, and sends one message per sensor. It also sends its GPS position, so it appears on the map on the Zones page.

## Start with the secure broker

This is the setup with `docker-compose.secure.yml`. Add the `-f` options you normally use, with `docker-compose.secure.yml` among them.

1. In the dashboard open **Management → Add device**, choose the organization and zone, and create a code.
2. Put the code and the HTTPS address of the backend in `.env`:

   ```bash
   DEMO_PROVISIONING_TOKEN=<code>
   DEMO_API_URL=https://api.example.com
   ```

3. Start it:

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.secure.yml --profile demo up -d --build --no-deps demo-device
   docker logs agronode-demo-device
   ```

The log shows the new device ID. The code works once; after that the device uses the credentials saved in the `demo-device-data` volume, so you can remove the code from `.env`.

`infra/vernemq/certs/ca.crt` is trusted for both the broker and the API. The broker certificate must be valid for the name `vernemq`.

## Start with the open broker

Without `docker-compose.secure.yml` no code is needed. The device connects without a password as `demo-device-1`:

```bash
docker compose --profile demo up -d --build demo-device
```

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `DEMO_PROVISIONING_TOKEN` | – | One-time code, needed only for the first start |
| `DEMO_API_URL` | – | Backend address used for registration |
| `DEMO_GPS_LAT`, `DEMO_GPS_LON` | `44.756`, `19.214` | Position in degrees |
| `DEMO_PUBLISH_INTERVAL_SECONDS` | `15` | Pause between readings |
| `DEMO_DEVICE_ID` | `demo-device-1` | Device ID, only without a code |
| `DEMO_MQTT_HOST`, `DEMO_MQTT_PORT` | `vernemq`, `1883` (secure: `8883`) | Broker |

Run the start command again after a change.

## What it sends

| Sensor | Values |
|---|---|
| `dht11-temp` | 19–31 °C, one wave per hour |
| `dht11-humidity` | 46–78 %, falls when the temperature rises |
| `co2` | 415–825 ppm |
| `soil_moisture` | 32–58 %, one wave in two hours |
| `battery` | falls from 100 to 40 % during a day (UTC) |

Set a maximum of 28 °C on `dht11-temp` to see an alarm come and go within the hour. The message format is in [MQTT_CONTRACT.md](../MQTT_CONTRACT.md).

## Stop or start over

```bash
docker compose --profile demo stop demo-device
```

To register as a new device, remove the container and its saved credentials, then start with a new code:

```bash
docker rm -f agronode-demo-device
docker volume rm agronode_demo-device-data
```

## Problems

| Log message | What to do |
|---|---|
| `this broker needs a registered device` | Set the code and the API address as above |
| `registration refused (HTTP 401)` | The code was used, revoked or has expired. Create a new one |
| `registration refused (HTTP 403): https is required` | `DEMO_API_URL` must be the HTTPS address |
| `no connection to …` | The address is not reachable from the container, or its certificate is not trusted |
| `connection to the broker ended` | The broker is down or refuses the device, for example because it was disabled in Management. It keeps trying |
