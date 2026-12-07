# ADR-005: TanStack Query for REST Server State

- **Status:** Proposed
- **Context area:** Server-state management

## Context

The frontend currently stores REST responses inside page components and
imperative `useEffect` calls. It does not cache, deduplicate, or consistently
invalidate server resources.

## Decision

Introduce **TanStack Query** for REST data.

Use query keys for devices, sensors, organizations, telemetry, aggregates,
triggers, and trigger events. Use mutations for create, update, delete, and
evaluation operations. Mutations invalidate only the affected queries.

Keep Axios as the HTTP implementation and isolate it behind feature API
adapters.

## Alternatives considered

- **React state only:** already causes duplication and manual loading/error
  coordination.
- **Redux Toolkit:** unnecessary boilerplate for REST resources at the current
  scale.
- **Zustand for server state:** possible, but reimplements cache semantics.

## Consequences

- Repeated resource reads are cached and deduplicated.
- Loading, errors, retries, and invalidation are consistent.
- Query keys become part of feature API documentation.
- React components do not own REST response lifecycles.
