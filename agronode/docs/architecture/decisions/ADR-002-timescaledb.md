# ADR-002: TimescaleDB for sensor time series

- **Status:** Accepted
- **Context area:** Storage

## Context

Sensor readings are append-heavy, time-ordered, and queried by time range and
aggregation. Devices, users, organizations, and triggers are relational and
need transactional consistency.

## Decision

Split storage in two:

- **PostgreSQL 16** for relational data (devices, organizations, users,
  triggers, sensor metadata).
- **TimescaleDB** for telemetry, with one hypertable per sensor
  (`ts_<sensor_id>`), created on the first reading.

Each database has its own migrations (`database/migrations/` and
`database/tsmigrations/`).

## Consequences

- Efficient time-range queries and aggregation for charts.
- Two connections and two migration paths to operate and back up.
- Readings and device records are not joined in SQL; organization scoping is
  enforced in the repository layer.
- The Timescale adapter keeps the domain independent of this choice.
