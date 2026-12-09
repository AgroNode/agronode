# ADR-003: Go for the backend

- **Status:** Accepted
- **Context area:** Backend

## Context

The backend consumes MQTT messages, serves REST and WebSocket clients, runs
background workers, and evaluates triggers concurrently.

## Decision

Implement the backend in **Go** using Gin for HTTP, GORM for persistence, and
the Paho MQTT client. Structure it incrementally as a hexagonal architecture:
framework-free `domain`, `application` use cases and ports, and outbound
adapters.

## Consequences

- Goroutines suit concurrent MQTT handling, WebSocket fan-out, and workers.
- A single small static binary simplifies the Docker image.
- The migration to hexagonal layout is incremental, so legacy `services` and
  `repositories` packages coexist with the new ones until each flow moves.
- Portable use cases and domain rules are testable without a database or broker.
