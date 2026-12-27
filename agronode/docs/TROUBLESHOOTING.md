# Troubleshooting

Run the commands in `agronode/`. Start with the first check: it usually shows which section you need.

```bash
docker compose ps                                   # every service should be "Up"
docker compose logs --tail 50 backend
docker compose exec vernemq vmq-admin session show --client_id --is_online --peer_host
```

The last command lists MQTT connections. You should see the backend and every connected board (its `client_id` is the device ID). An old backend entry with `false` is harmless.

| Problem | Section |
|---|---|
| Dashboard works, but a board sends nothing | [Board sends no data](#board-sends-no-data) |
| The page does not open or shows an error | [Dashboard does not open](#dashboard-does-not-open) |
| Everything stopped after a router or network change | [The server's address changed](#the-servers-address-changed) |
| Boards stopped connecting, certificate error | [Broker certificate expired](#broker-certificate-expired) |
| Works at home, but not over the internet | [Cloudflare Tunnel](#cloudflare-tunnel) |

## Board sends no data

A silent board is shown as offline only after about 15 minutes (`DEVICE_INACTIVITY_MIN`), so check the time of the last reading.

1. **Is the data stopped?** Someone may have stopped it from the dashboard. After a page reload the dashboard no longer knows this and shows the data as started. Press **Stop data**, then **Start data**, or restart the board.
2. **Is the board connected?** Look for its device ID in the list of MQTT connections.
   - Connected, but no readings: check the sensor wiring. The console shows `DHT read failed`.
   - Not connected: check its power and WiFi, then restart it.
3. **Read the board's console** over USB:

   ```bash
   arduino-cli monitor -p /dev/ttyUSB0 -c baudrate=115200
   ```

| Console | Cause |
|---|---|
| `Connecting WiFi....` without end | Wrong WiFi name or password, or weak signal |
| `Epoch now:` followed by a small number | The board did not get the time, so it cannot check certificates. Check internet access and NTP (UDP 123) |
| `MQTT connect failed, state=-2` | Broker not reachable, its address changed, or its certificate is not trusted |
| `Broker refused credentials` | The device is disabled or revoked, its password was changed, or the broker cannot reach the backend. The board tries again after 5 minutes |
| `RECOVERY: ...` | See [firmware README](../firmware/esp32_dht22_publisher/README.md#when-something-goes-wrong) |

## Dashboard does not open

Replace `<domain>` with `TRAEFIK_DOMAIN` from `.env`. This test skips DNS:

```bash
curl -H "Host: api.<domain>" http://127.0.0.1/api/health    # {"status":"ok"}
```

- **The test works, but the address does not:** the problem is DNS or the network. Names under `nip.io` need a working DNS server. Some routers block them; then set the DNS server to `1.1.1.1`.
- **The test fails:** look at `docker compose ps` and the logs of `backend` and `traefik`.
- **`403`, "Blocked request. This host is not allowed":** the local frontend image accepts only `localhost` names and IP addresses. Add your domain to `preview.allowedHosts` in `frontend/vite.config.ts` and rebuild the frontend. `Dockerfile.prod` does not have this limit.
- **The page opens, but login always fails:** the page says that the password is wrong even when it cannot reach the API. The API address is fixed when the image is built. After changing `TRAEFIK_DOMAIN`, run `docker compose up -d --build frontend`.
- **Forgotten password:** changing `FRONTEND_LOGIN_PASSWORD` does not change an existing user.
- **Data loads slowly or not at all:** requests stop after 10 seconds, and live mode loads the whole history of the device. This is a [known limit](../frontend/docs/UI.md#known-limits).

## The server's address changed

This applies when boards reach the server by its IP address on the local network. The address is stored in the broker certificate, in every board and possibly in `TRAEFIK_DOMAIN`, so the simplest fix is to **get the old address back**. Reserve it for the server in the router's DHCP settings.

If the address must change:

1. Create a new broker certificate for the new address (next section).
2. Update `TRAEFIK_DOMAIN` in `.env` if it contains the address, then run `docker compose up -d --build`.
3. In `secrets.h` of every board, change `MQTT_HOST` and upload the firmware again. Leave `PROVISIONING_TOKEN` empty. The saved credentials stay in the board.

## Broker certificate expired

Check the date and the address in the certificate:

```bash
openssl x509 -in infra/vernemq/certs/server.crt -noout -enddate -ext subjectAltName
```

To renew it, use the last two `openssl` commands and the `chown` line from [PRODUCTION.md](PRODUCTION.md#broker-certificate), with the **same** `ca.crt` and `ca.key`. The boards trust that CA, so they do not need new firmware. If boards connect by IP address, write `subjectAltName=IP:<address>,DNS:<address>` instead of `DNS:$MQTT_HOST`.

Then restart the broker:

```bash
docker compose restart vernemq
```

If `ca.key` is lost, create a new CA and upload firmware with the new `ca.crt` to every board.

## Cloudflare Tunnel

Applies when `docker-compose.tunnel.yml` is in use. The tunnel carries the page and the API, not MQTT, so boards must be on the server's network.

```bash
docker logs --tail 30 agronode-cloudflared
```

- **`Registered tunnel connection` in the log:** the tunnel works. Check the routes in the Cloudflare dashboard: `<domain>` and `api.<domain>`, both to `http://traefik:80`.
- **Token error:** put the current token in `CLOUDFLARE_TUNNEL_TOKEN` in `.env` and start the service again.
- **`no such host` or timeouts:** DNS on the server does not work. Restart the router or use `1.1.1.1`.
- **`404 page not found`:** the tunnel works, but `TRAEFIK_DOMAIN` differs from the domain in the route.

Do not add a wildcard route: Prometheus and Alertmanager have no login.
