# AgroNode Architecture Documentation

This folder describes AgroNode using the [C4 model](https://c4model.com/):
four levels of detail, from the whole system down to the code.

| Level | Document | Audience |
|-------|----------|----------|
| 1 | [System Context](c1-system-context.md) | Everyone |
| 2 | [Containers](c2-container.md) | Developers, operators |
| 3 | [Components](c3-component.md) | Developers |
| 4 | [Code](c4-code.md) | Backend developers |

## Architecture Decision Records

| ADR | Decision |
|-----|----------|
| [ADR-001](decisions/ADR-001-vernemq.md) | VerneMQ as the MQTT broker |
| [ADR-002](decisions/ADR-002-timescaledb.md) | TimescaleDB for sensor time series |
| [ADR-003](decisions/ADR-003-go-backend.md) | Go for the backend |

## Frontend architecture documents

- [Frontend architecture](frontend-architecture.md)
- [Frontend folder structure](frontend-folder-structure.md)
- [Frontend data flow](frontend-data-flow.md)
- [Frontend state management](frontend-state-management.md)
- [Frontend migration plan](frontend-migration-plan.md)

### Proposed frontend ADRs

| ADR | Proposed decision |
|-----|-------------------|
| [ADR-004](decisions/ADR-004-feature-oriented-frontend.md) | Feature-oriented modular SPA |
| [ADR-005](decisions/ADR-005-tanstack-query.md) | TanStack Query for REST/server state |
| [ADR-006](decisions/ADR-006-realtime-zustand.md) | Zustand only for realtime read state |

## Related documents

- [Overview and data flow](../../ARCHITECTURE.md)
- [MQTT contract](../../MQTT_CONTRACT.md)
- [Backend design](../../backend/docs/DESIGN.md)
- [Backend hexagonal layout](../../backend/docs/ARHITEKTURA.md)

> Diagrams use Mermaid, which GitHub and VS Code render natively.
