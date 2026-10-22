# Production deployment

Needs Docker Compose 2.24+, ports 80 and 443 open, and DNS records for `<domain>`, `api.<domain>` and `grafana.<domain>`.

```bash
cd agronode
cp .env.production.example .env    # fill in every value
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
```

Compose stops if a required secret is missing. The backend also refuses to start with `APP_ENV=production` and a default or short secret.

## What is reachable

| Service | Access |
|---|---|
| Frontend, API, Grafana | HTTPS through Traefik |
| MCP (`/mcp`, bearer token) | `127.0.0.1:8090` on the server |
| Prometheus, Alertmanager | `127.0.0.1:9090`, `127.0.0.1:9093` |
| MQTT | `MQTT_BIND_ADDRESS:1883` |
| PostgreSQL, TimescaleDB, Loki, Ollama | Docker network only |

To use MCP from another machine: `ssh -L 8090:127.0.0.1:8090 <server>`.

## Existing data

Passwords in `.env` apply only to new volumes and accounts. For an existing installation, first change them in place:

- PostgreSQL and TimescaleDB: `ALTER USER postgres PASSWORD '...'` in each database.
- Admin account: `FRONTEND_LOGIN_PASSWORD` does not change an existing user's password.
- Grafana: `grafana cli admin reset-admin-password`.

A new `SESSION_SECRET` signs everyone out.

## Before exposing to the internet

- **MQTT has no authentication or TLS.** Anyone who can reach the port can send telemetry and activation commands. Keep it on a LAN or VPN until the broker, backend and firmware support credentials.
- **There are no automatic backups.** Schedule `pg_dump` for both databases and copy the result off the server.
- Alertmanager needs a real receiver in `infra/monitoring/alertmanager/alertmanager.yml`.
