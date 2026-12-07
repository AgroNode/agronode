# Proposed Frontend Folder Structure

This is the target structure, not an inventory of implemented folders. See
the [migration status](frontend-migration-plan.md#implementation-status).

```text
frontend/src/
├── app/
│   ├── App.tsx
│   ├── router.tsx
│   ├── providers.tsx
│   └── bootstrap.tsx
├── pages/
│   ├── login/
│   ├── admin/
│   ├── organization/
│   └── not-found/
├── layouts/
│   ├── AdminLayout.tsx
│   └── OrganizationLayout.tsx
├── features/
│   ├── auth/
│   │   ├── api/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── model/
│   │   └── index.ts
│   ├── organizations/
│   │   ├── api/
│   │   ├── components/
│   │   ├── hooks/
│   │   └── model/
│   ├── devices/
│   │   ├── api/
│   │   ├── components/
│   │   ├── hooks/
│   │   └── model/
│   ├── sensors/
│   │   ├── api/
│   │   ├── components/
│   │   └── model/
│   ├── telemetry/
│   │   ├── api/
│   │   ├── components/
│   │   ├── realtime/
│   │   ├── hooks/
│   │   └── model/
│   ├── triggers/
│   │   ├── api/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── fuzzy/
│   │   └── model/
│   ├── stream-control/
│   │   ├── api/
│   │   └── components/
│   ├── admin-chat/
│   │   ├── api/
│   │   ├── components/
│   │   └── realtime/
│   └── notifications/
│       ├── api/
│       ├── components/
│       └── model/
├── entities/
│   ├── user/
│   ├── organization/
│   ├── device/
│   ├── sensor/
│   ├── telemetry/
│   └── trigger/
├── shared/
│   ├── api/
│   │   ├── httpClient.ts
│   │   ├── apiError.ts
│   │   └── queryClient.ts
│   ├── realtime/
│   │   ├── createReconnectableSocket.ts
│   │   ├── connectionStore.ts
│   │   └── types.ts
│   ├── ui/
│   │   ├── Button/
│   │   ├── Modal/
│   │   ├── EmptyState/
│   │   └── ErrorState/
│   ├── i18n/
│   ├── validation/
│   ├── utils/
│   └── test/
└── test/
    ├── setup.ts
    └── test-utils.tsx
```

## Module ownership

| Module | Owns |
|---|---|
| `app` | Router, providers, session bootstrap, global error boundary |
| `pages` | Route-level composition |
| `layouts` | Navigation and role-specific application shells |
| `features/*` | User actions and feature workflows |
| `entities/*` | Stable domain types, normalization, and cross-feature primitives |
| `shared/*` | Infrastructure and reusable UI with no feature knowledge |

Future bounded contexts, such as farms or greenhouse zones, should become
new `features/*` modules or, if their workflow becomes substantial, move to
their own entity and feature pair.

## Public module APIs

Do not import internal files across module boundaries. Each feature and entity
exports only a deliberate public API, usually from `index.ts`.

Examples:

```text
features/telemetry/index.ts
features/triggers/index.ts
entities/device/index.ts
shared/realtime/index.ts
```

Pages may compose public APIs from features. Components inside a feature may
import entities and shared modules.

## Dependency rules

Allowed dependencies:

```text
app -> pages -> features -> entities -> shared
app -> layouts -> features -> entities -> shared
features -> entities -> shared
entities -> shared
shared -> no application feature
```

Explicitly prohibited:

- One feature importing another feature's internal files.
- `entities/*` importing `features/*`.
- `shared/*` importing `app`, `pages`, `features`, or `entities`.
- API and WebSocket hooks imported directly into reusable UI components.
- Cyclic imports between features.
