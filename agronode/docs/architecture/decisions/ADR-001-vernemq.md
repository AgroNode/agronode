# ADR-001: VerneMQ as the MQTT broker

- **Status:** Accepted
- **Context area:** Device messaging

## Context

ESP32 devices publish telemetry and receive activation commands over MQTT.
The earlier architecture notes referred to Mosquitto. The platform needs a
broker that can scale beyond a single node, supports ACLs, and exposes metrics
for the observability stack.

## Decision

Use **VerneMQ** (`vernemq/vernemq:1.12.3`) as the MQTT broker, exposed on
port 1883 inside `agronode-net`. Mosquitto remains only as the client image
for the demo device.

## Consequences

- Clustering and shared subscriptions are available if load grows.
- Prometheus can scrape broker metrics; alerts live in
  `infra/monitoring/prometheus/alerts/vernemq-alerts.yml`.
- Access rules are managed in `infra/vernemq/vmq.acl`. The current ACL is
  permissive (`topic #`) and should be tightened for production.
- Documents that still mention Mosquitto as the broker are outdated.
