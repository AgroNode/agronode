# Frontend State Management

This is the target strategy. TanStack Query currently handles organization,
device, sensor, telemetry and trigger reads; the dashboard still holds copies
of some results and live readings. A feature hook batches realtime events and
manages trigger transitions. Zustand and Redux Toolkit are not installed.

## State categories

| Category | Recommended owner | Example |
|---|---|---|
| Server state | TanStack Query | devices, telemetry history, triggers, organizations |
| Client/session state | React Context or small typed store | authenticated user, organization scope |
| UI state | Component local state | selected tab, open modal, form draft |
| URL state | React Router | route, organization selection, filters |
| Realtime state | Dedicated realtime store | live readings, status events, connection status |
| Derived state | `useMemo` or selectors | latest readings, chart datasets, sensor visibility |

## TanStack Query

Introduce TanStack Query as the source of truth for REST server state. It
provides caching, deduplication, invalidation, loading and error state, retries,
and testable query keys.

Initial query areas:

- Organizations
- Devices
- Sensors
- Historical telemetry
- Aggregates
- Triggers
- Trigger events

Mutations for trigger saves, stream control, and deletions must invalidate only
the affected query keys.

## React Context

Context is appropriate for application-level dependencies that change
infrequently:

- Session and authorization role
- Active organization scope
- I18n locale
- Query client and realtime status provider

Do not place high-frequency telemetry readings in Context. Context updates
would re-render every consumer.

## Zustand

Introduce Zustand only if a shared realtime read model and connection status
are needed beyond the existing dashboard. It could hold:

- Latest live readings
- Device status events
- Telemetry socket status
- Device-status socket status
- Admin-chat status

Zustand should not become a duplicate REST cache. Historical telemetry and
mutations remain in TanStack Query.

Do not introduce Zustand for auth, organization selection, or modal state.

## Redux Toolkit

Redux Toolkit is not recommended for the current platform size. It would add
boilerplate without solving the main problems. Reconsider it only if multiple
independent teams, complex offline synchronization, or undoable workflows
justify explicit action history and middleware.

## Realtime telemetry strategy

Live telemetry should:

1. Enter through a dedicated WebSocket adapter.
2. Pass runtime event validation.
3. Normalize the event into an entity model.
4. Update the realtime store through a selector or reducer.
5. Merge into a bounded one-hour or configurable chart buffer.
6. Batch updates on a short interval (for example, 500 ms).

Historical and live datasets may be combined in chart hooks, but they must not
share the same React Query cache by mistake.

## Session strategy

Keep the existing `localStorage` session adapter during migration, but isolate
it behind an auth feature.

Future improvements:

- Move session bootstrap into an application provider.
- Make organization scope derived from route/session state where possible.
- Clear auth state centrally on 401 responses.
- Never rely on frontend role checks to enforce authorization.
