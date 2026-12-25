#!/usr/bin/env bash
# Dumps PostgreSQL and TimescaleDB from the running Compose stack. See docs/PRODUCTION.md.
#   BACKUP_DIR            where the dumps go (default: /var/backups/agronode)
#   BACKUP_RETENTION_DAYS delete older dumps (default: 14)
set -euo pipefail
umask 077

backup_dir=${BACKUP_DIR:-/var/backups/agronode}
retention_days=${BACKUP_RETENTION_DAYS:-14}
stamp=$(date -u +%Y%m%dT%H%M%SZ)

mkdir -p "$backup_dir"
backup_dir=$(cd "$backup_dir" && pwd)
cd "$(dirname "$0")/../.."
trap 'rm -f "$backup_dir"/*-"$stamp".dump.partial' EXIT

for service in postgres timescaledb; do
  target="$backup_dir/$service-$stamp.dump"
  # Expanded inside the container, which knows its own user and database.
  # shellcheck disable=SC2016
  docker compose exec -T "$service" sh -c 'exec pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$target.partial"
  # A truncated dump has no readable table of contents.
  docker compose exec -T "$service" pg_restore --list < "$target.partial" > /dev/null
  mv "$target.partial" "$target"
  echo "$target"
done

# Reached only when both new dumps are good, so a failing backup never deletes the old ones.
find "$backup_dir" -maxdepth 1 -type f \( -name 'postgres-*.dump' -o -name 'timescaledb-*.dump' \) -mtime "+$retention_days" -delete
