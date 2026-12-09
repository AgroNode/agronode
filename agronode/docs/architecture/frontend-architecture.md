# Frontend Architecture

> This document describes the original baseline and target architecture. The
> current implementation is partial; see [migration status](frontend-migration-plan.md#implementation-status).

## 1. Current state

The frontend is a React 19 + TypeScript single-page application built with
Vite. It uses React Router, Axios, Recharts, a custom i18n implementation,
REST APIs, and WebSockets.

The present structure is organized by technical responsibility:

- `pages/`
- `components/`
- `api/`
- `types/`
- `utils/`
- `charts/`
- `i18n/`

This is a valid small-application architecture, but it is reaching its limits.
The main problem is not a missing library: the main problem is concentration of
business behavior and UI state in `DashboardPage.tsx`, which is 1,930 lines.

## 2. Observed architectural problems

1. **Oversized dashboard page**
   - `DashboardPage` owns organization scope, devices, sensors, telemetry,
     historical data, live data, triggers, stream commands, tabs, modals, chat,
     and fuzzy-trigger configuration.
   - It is difficult to test, modify, and split into independent teams.

2. **Mixed responsibilities**
   - Pages call API functions directly.
   - Pages create WebSocket connections.
   - API, UI, and domain types are in several places.
   - Realtime merge rules are implemented in the page.

3. **State duplication**
   - Historical telemetry, live telemetry, selected device, sensor snapshots,
     status events, triggers, loading flags, errors, and UI state are all stored
     as separate `useState` values.
   - The page manually coordinates these values.

4. **API and transport coupling**
   - Axios setup is isolated, but endpoint functions and response types are
     spread across `api/telemetryApi.ts`.
   - WebSocket URL construction and reconnection are copied in transport
     modules.
   - Page components need to know transport details.

5. **Weak feature boundaries**
   - Shared components do not identify which feature owns them.
   - Dashboard features have no module-level public API.
   - Import paths can grow into a circular dependency graph.

6. **Security-related client state**
   - Session and organization scope are stored in `localStorage`.
   - A local copy of session state is not a security boundary.
   - Authorization must always be enforced by the Go backend.

## 3. Architecture approaches evaluated

### Feature-Based Architecture

An application is organized around capabilities such as auth, devices,
telemetry, triggers, organizations, and notifications.

**Advantages:** strongest fit for a growing IoT product, cohesive modules,
independent development, easier extraction to a package or microfrontend later.

**Disadvantages:** requires clear dependency rules and may duplicate
responsibilities if boundaries are not reviewed.

**Suitability:** Primary.

### Feature-Sliced Design

FSD adds explicit layers (`app`, `pages`, `widgets`, `features`, `entities`,
`shared`) and strict import directions.

**Advantages:** excellent modular boundaries and clear conventions.

**Disadvantages:** introduces a larger vocabulary and can feel heavy for a
small team. A full FSD migration can become a rewrite.

**Suitability:** Good as a source of conventions, but use a simplified
feature-oriented adaptation rather than a literal all-layers implementation.

### Clean Architecture principles

Clean Architecture separates domain rules from UI and infrastructure through
ports and adapters.

**Advantages:** testable business rules and low framework coupling.

**Disadvantages:** excessive abstractions if applied to every component,
hook, and API call.

**Suitability:** Use selected principles: domain entities, explicit feature
API functions, and transport adapters. Do not introduce interfaces for trivial
React components.

### Domain-Driven Design

DDD identifies bounded contexts and ubiquitous domain language.

**Advantages:** useful boundaries for organizations, farms, locations,
devices, sensors, and telemetry.

**Disadvantages:** tactical patterns such as aggregates and repositories can
overcomplicate a TypeScript SPA.

**Suitability:** Use bounded-context naming and domain models, not full DDD
tooling.

### Component-Based Architecture

Components encapsulate UI and compose hierarchically.

**Advantages:** reusability and React-native composition.

**Disadvantages:** does not define server state or feature boundaries.

**Suitability:** Complement every other approach.

### Layer-Based Architecture

The current architecture groups code by `pages`, `components`, `api`, and
`types`.

**Advantages:** simple and familiar.

**Disadvantages:** cross-feature imports and large page components.

**Suitability:** Replace with feature modules plus shared infrastructure.

## 4. Recommendation

Use a **feature-oriented modular SPA**, inspired by the dependency discipline
of FSD and the domain boundaries of DDD.

Recommended principles:

- Features own user actions and feature UI.
- Entities own stable business models and their public hooks.
- Shared code is framework-neutral or reusable UI infrastructure.
- The app layer owns providers, global routing, and application bootstrap.
- Pages compose features; they do not contain domain workflows.
- Transport modules implement REST/WebSocket details outside React components.
- Imports follow explicit dependency rules.
- Add no microfrontend boundary and no global state library initially.

This is simpler than a full Clean Architecture implementation and more
sustainable than maintaining `components/` and `pages/` as isolated buckets.

## 5. Quality attributes

| Quality attribute | How the architecture addresses it |
|---|---|
| Maintainability | One feature owns routes, UI, queries, models, and tests |
| Modifiability | Changing a trigger or telemetry contract stays inside its feature |
| Testability | Pure domain helpers, API adapters, and feature hooks can be tested |
| Scalability | New farm, location, alert, and notification features can be isolated |
| Reusability | Shared UI primitives and typed infrastructure are framework-neutral |
| Performance | React Query caching and focused realtime stores limit re-fetching/renders |
| Reliability | Central reconnection, status, and error handling |
| Security | Backend authorization remains authoritative; client routes are UX only |
| Developer experience | Public module APIs and strict import conventions reduce discovery cost |

Primary trade-off: the new structure requires a migration period in which old
and new folders coexist. The migration must be incremental and must not leave
feature internals imported from unrelated directories.
