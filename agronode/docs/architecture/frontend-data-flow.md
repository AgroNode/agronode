# Frontend Data Flow

This describes the target flow. Organization, device, sensor, telemetry and
trigger reads use TanStack Query. The dashboard still coordinates data and
holds live readings and snapshots, while a telemetry feature hook owns socket
lifecycle, batching and trigger transitions. The backend checks device
ownership before delivering realtime events to scoped subscribers;
client-side filtering is not an authorization boundary.

## REST flow

```mermaid
sequenceDiagram
    participant C as React component
    participant H as Feature hook
    participant Q as TanStack Query
    participant A as REST API adapter
    participant I as HTTP client
    participant B as Go backend

    C->>H: Render / trigger action
    H->>Q: useQuery / useMutation
    Q->>A: Endpoint call
    A->>I: Typed request
    I->>B: HTTP + auth + organization scope
    B-->>I: JSON response
    I-->>A: Response
    A-->>Q: Validated domain DTO
    Q-->>H: Data / loading / error
    H-->>C: Render
```

Rules:

- Components do not call Axios directly.
- Feature hooks call typed API adapters.
- Feature API modules may import entity DTO mappers.
- `httpClient` owns base URL, timeout, auth headers, organization headers,
  and centralized 401 handling.
- API responses are mapped to entity types at the transport boundary.

## WebSocket flow

```mermaid
sequenceDiagram
    participant B as Go backend
    participant S as Shared socket service
    participant R as Realtime store
    participant H as Telemetry feature
    participant C as React chart

    B-->>S: /ws/telemetry event
    S->>S: Parse JSON + validate shape
    S->>R: normalize + merge
    R-->>H: subscribed snapshot
    H-->>C: latest readings / chart state
```

The frontend must communicate only with the Go backend WebSocket endpoints:

- `/ws/telemetry`
- `/ws/devices`
- `/ws/admin/chat`

The frontend must not connect to VerneMQ or MQTT.

## Shared socket behavior

Create one reconnectable WebSocket primitive that supports:

- Explicit URL construction.
- Authentication and organization query parameters.
- Connection states: `idle`, `connecting`, `connected`, `disconnected`,
  `reconnecting`, `failed`.
- Exponential or fixed reconnect delay. Fixed 3-second reconnect is acceptable
  as an initial implementation.
- Cleanup on unmount.
- Maximum reconnect handling or a manual retry action for long outages.
- A pause or reconnect trigger when organization scope changes.
- Message parse error reporting without crashing the application.

Feature-specific sockets provide:

- Path.
- Runtime event parser.
- Event handler.
- Feature-specific status presentation.

## Historical telemetry

Historical retrieval uses TanStack Query:

- Device and sensor are query-key dimensions.
- Period and custom date range are query-key dimensions.
- Aggregate and raw reading requests use separate query functions.
- `staleTime`, `gcTime`, and retry behavior are configured per endpoint.
- Date changes invalidate or refetch the relevant query naturally through its
  key.
- Downsampling belongs in a telemetry feature utility before chart rendering,
  not in a page component.

## Trigger mutations

Trigger create/update/delete operations use mutations:

- Save trigger.
- Delete trigger.
- Evaluate trigger preview.
- Evaluate saved trigger.

Successful mutation invalidates the trigger list and the specific trigger
query. Evaluation mutations do not invalidate server data.

## Error handling

Create centralized frontend error types:

- `NetworkError`
- `AuthenticationError`
- `AuthorizationError`
- `ValidationError`
- `ServerError`
- `RealtimeError`

React Query provides loading/error metadata for REST operations. Realtime errors
are reported through connection status and feature-level toasts or banners.
