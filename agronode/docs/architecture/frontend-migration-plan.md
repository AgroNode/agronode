# Frontend Migration Plan

## Implementation status

The migration is in progress. The app provider, auth/session module,
organization loader, feature API modules, shared WebSocket transport, event
guards, and telemetry helper tests have been introduced. TanStack Query is
used for organization, device, sensor, telemetry and trigger reads, with keys
including the organization scope. Trigger saves and deletes invalidate their
device's cached trigger queries. Query caches are cleared on session and scope
changes.

Trigger editing, preview, stream control, realtime socket lifecycle, live
batching and threshold transitions are in feature modules. Telemetry loading
is also in a feature module, and dashboard tabs (overview, telemetry,
sensors, triggers) have been extracted into feature views. Changing telemetry
filters does not reconnect the sockets.
The dashboard still owns data orchestration and live snapshots while feature
views render UI; reactive query/mutation ownership is still mixed between
hooks and page composition. Browser checks with a mock backend cover realtime
activation and recovery, but real-backend and end-to-end coverage remain
necessary. The phases below describe the remaining target, not completed
functionality. Zustand is not installed.

**Backend realtime:** telemetry and device events are checked against the
device's organization before delivery. Organization users are restricted to
their authenticated scope; administrators may select a scope or view all.
Query cache isolation and client-side filtering are not authorization
boundaries. Real-backend multi-tenant end-to-end testing remains necessary.

The migration is incremental. Every step must leave the application buildable
and runnable. Do not replace pages and state management in one commit.

## Target conventions

- Keep Vite and React Router.
- Add TanStack Query before adding another global state library.
- Add Zustand only for realtime state if a cross-page need is demonstrated.
- Preserve existing REST endpoints and WebSocket payloads.
- Keep old API imports available until the feature migration is complete.
- Use feature public APIs as soon as a feature is introduced.
- Add tests before splitting the largest component.

## Phase 0: Safety and baseline

1. Build and lint the frontend.
2. Document the existing route and API behavior.
3. Inventory `DashboardPage` responsibilities and state.
4. Define Vitest/React Testing Library tooling if test infrastructure is absent.
5. Add the HTTP and WebSocket runtime contracts only if needed to type existing
   behavior.

Exit condition: the existing application has a repeatable build and baseline
smoke tests.

## Phase 1: Infrastructure slice

Create the `app/` and `shared/` foundations without moving product features:

- Move router definitions into `app/router.tsx`.
- Move providers into `app/providers.tsx`.
- Keep the HTTP client in `shared/api/httpClient.ts`.
- Create reusable `createReconnectableSocket`.
- Create test setup and error primitives.

Preserve the existing `App.tsx` re-export or wrapper while callers migrate.

Exit condition: no application behavior changes.

## Phase 2: Auth feature

Move login and session handling into `features/auth/`:

- `LoginPage`
- `login` API
- `SessionInfo`
- `loadSession`, `saveSession`, `clearSession`
- route guard logic

Move organization scope into the organization/auth feature boundary.

Exit condition: login, logout, role routing, and organization scope work with
the same backend contracts.

## Phase 3: Telemetry and realtime feature

Extract the telemetry transport and domain model first:

- `entities/telemetry`
- `features/telemetry/api`
- `features/telemetry/realtime`
- `features/telemetry/hooks`
- chart adapters

Introduce TanStack Query for devices, sensors, historical telemetry, and
aggregates. Introduce a realtime store for live readings and status events.

Do not split the entire dashboard in this step.

Exit condition: live and historical views consume the new telemetry feature
through one public API.

## Phase 4: Devices and organization features

Split the dashboard around stable entities:

- Device selector
- Device metadata
- Sensor cards and visibility
- Organization scope
- Device status
- Stream control

Exit condition: dashboard no longer owns REST calls for devices and sensors.

## Phase 5: Triggers feature

Extract trigger workflows and fuzzy logic:

- Trigger list and edit
- Min/max trigger
- Fuzzy trigger editor
- Trigger preview/evaluation
- Trigger execution events

Exit condition: `DashboardPage` does not own trigger state or API calls.

## Phase 6: Split the dashboard page

Replace the dashboard tab state and scattered feature panels with route or
composition-based feature views:

- Overview
- Telemetry
- Sensors
- Triggers
- Chat

Keep the shared dashboard shell and organization scope only.

Exit condition: `DashboardPage` is primarily composition, not business logic.

## Phase 7: Add bounded future features

Only after stable boundaries exist, add:

- Farms and locations
- Greenhouses, orchards, and zones
- Notifications and alert policy
- Role and permission management
- Organization administration

## First three modules

### 1. Auth and session

Reason: smallest boundary, role routing and organization scope affect every
feature, and 401/session behavior should be centralized early.

### 2. Telemetry and realtime

Reason: largest architectural risk, highest data volume, and multiple transport
and state concerns currently concentrated in the dashboard.

### 3. Devices and sensors

Reason: telemetry and triggers depend on the selected device and sensor model.
Separating this stable entity removes repeated API and selection logic.

## Compatibility

During migration:

- Keep existing API response shapes unchanged.
- Keep route paths unchanged.
- Keep i18n keys unchanged.
- Keep organization scope behavior unchanged.
- Add adapters instead of rewriting backend contracts.
- Run build, lint, and smoke tests after each phase.
