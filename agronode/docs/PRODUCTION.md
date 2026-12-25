# Production deployment

Needs Docker Compose 2.24+, ports 80, 443 and 8883 open, and DNS records for `<domain>`, `api.<domain>`, `grafana.<domain>` and the MQTT host (e.g. `mqtt.<domain>`).

```bash
cd agronode
cp .env.production.example .env    # fill in every value
export COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml:docker-compose.secure.yml
docker compose up -d --build
docker compose ps
```

Create the broker certificate first (next section). `docker-compose.secure.yml` must be last.

Compose stops if a required secret is missing. The backend also refuses to start with `APP_ENV=production` and a default or short secret.

## Broker certificate

The broker needs `ca.crt`, `server.crt` and `server.key` in `infra/vernemq/certs/`. With a private CA:

```bash
cd infra/vernemq/certs
MQTT_HOST=mqtt.example.com
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=AgroNode MQTT CA" \
  -addext "keyUsage=critical,keyCertSign,cRLSign" -keyout ca.key -out ca.crt
openssl req -newkey rsa:2048 -nodes -subj "/CN=$MQTT_HOST" -keyout server.key -out server.csr
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 825 \
  -extfile <(printf "subjectAltName=DNS:$MQTT_HOST") -out server.crt
sudo chown 10000:10000 server.key && sudo chmod 400 server.key
```

VerneMQ runs as uid 10000. If it cannot read `server.key`, it restarts in a loop with `listener.ssl.keyfile invalid`.
Move `ca.key` off the server and keep it safe: it is needed to renew the certificate, and every device trusts it.

## What is reachable

| Service | Access |
|---|---|
| Frontend, API, Grafana | HTTPS through Traefik |
| MCP (`/mcp`, bearer token) | `127.0.0.1:8090` on the server |
| Prometheus, Alertmanager | `127.0.0.1:9090`, `127.0.0.1:9093` |
| MQTT | TLS on `8883`, credentials required |
| PostgreSQL, TimescaleDB, Loki, Ollama | Docker network only |

To use MCP from another machine: `ssh -L 8090:127.0.0.1:8090 <server>`.

## Existing data

Passwords in `.env` apply only to new volumes and accounts. For an existing installation, first change them in place:

- PostgreSQL and TimescaleDB: `ALTER USER postgres PASSWORD '...'` in each database.
- Admin account: `FRONTEND_LOGIN_PASSWORD` does not change an existing user's password.
- Grafana: `grafana cli admin reset-admin-password`.

A new `SESSION_SECRET` signs everyone out.

## Backups

`infra/backup/backup.sh` dumps both databases from the running stack and deletes dumps older than 14 days. Run it from cron as a user that can use Docker:

```cron
15 2 * * * BACKUP_DIR=/var/backups/agronode /opt/agronode/agronode/infra/backup/backup.sh >> /var/log/agronode-backup.log 2>&1
```

The dumps stay on the server, so copy them to another machine. Also keep `.env` and `infra/vernemq/certs/` somewhere safe: they are not in the dumps.

To restore into an empty installation, start only the databases, load the dumps, then start the rest:

```bash
docker compose up -d --wait postgres timescaledb

docker compose exec -T postgres sh -c \
  'pg_restore --exit-on-error --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < postgres-<time>.dump

ts() { docker compose exec -T timescaledb sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' sh "$1"; }
ts 'CREATE EXTENSION IF NOT EXISTS timescaledb'
ts 'SELECT timescaledb_pre_restore()'
docker compose exec -T timescaledb sh -c \
  'pg_restore --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < timescaledb-<time>.dump
ts 'SELECT timescaledb_post_restore()'

docker compose up -d
```

Use the same TimescaleDB image version for the restore as for the dump.

## Before exposing to the internet

- **Always include `docker-compose.secure.yml`.** Without it the broker is anonymous and unencrypted, and anyone who can reach `MQTT_BIND_ADDRESS:1883` can send telemetry and activation commands.
- **Existing devices stop connecting** once the secure broker is on, until they have credentials and TLS firmware. See [DEVICE_PROVISIONING.md](DEVICE_PROVISIONING.md#existing-devices).
- **Schedule backups** and try a restore once. See [Backups](#backups).
- **Alerts go nowhere by default.** Alertmanager needs a real receiver in `infra/monitoring/alertmanager/alertmanager.yml`.
