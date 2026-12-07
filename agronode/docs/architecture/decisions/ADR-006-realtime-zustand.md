# ADR-006: Zustand for Realtime Read State Only

- **Status:** Proposed
- **Context area:** Realtime state

## Context

Telemetry and device-status WebSockets produce high-frequency events. Holding
all realtime events in React Context or page-local state would cause duplicated
buffers and excessive rerenders.

## Decision

Consider a small **Zustand** store only when a shared realtime read model is
needed across views and React-local state is no longer sufficient:

- Live telemetry readings
- Device status events
- Socket connection status
- A bounded telemetry buffer

Zustand must not become a second REST cache. TanStack Query remains the source
of truth for historical and mutating server operations.

Realtime events enter through a shared reconnectable WebSocket adapter, are
runtime-validated, normalized, and then stored by the telemetry feature.

## Alternatives considered

- **React Context:** simple, but unsuitable for high-frequency updates shared
  across chart consumers.
- **Redux Toolkit:** unnecessary middleware and boilerplate for a focused
  realtime buffer.
- **Keep page-local state:** preserves the current coupling and makes other
  views unable to consume the same realtime stream.

## Consequences

- Live data can be consumed outside `DashboardPage`.
- Store updates are explicit and testable.
- Realtime and REST state have clear ownership.
- The store must merge and prune events carefully to avoid unbounded memory.
