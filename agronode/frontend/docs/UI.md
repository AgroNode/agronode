# How the interface works

What each screen shows and the rules behind it. Colors and fonts come from [visual-identity.png](visual-identity.png) and are defined in `src/tokens.css`.

## Layout

| Address | Who | Screen |
|---|---|---|
| `/login` | Everyone | Login |
| `/admin` | Role `admin` | Dashboard, with organization choice, management and chat |
| `/org` | Role `organization` | Dashboard of the user's own organization |

The sidebar lists devices and holds the organization, language, settings and logout. Below 820 px it becomes a menu opened with a button. The tabs have no address of their own, so a reload returns to Overview.

## Screens

| Screen | Content |
|---|---|
| Overview | Alarms, current value of every sensor with its limits and trend of the last hour, recent trigger events, device details |
| Telemetry | Graph with period and sensor choice, statistics, trigger events, CSV export |
| Sensors | Value, limits and last reading of every sensor, and a switch that stops or starts its data |
| Automation | Limits per sensor and the device they activate. Opens the preview and the fuzzy editor |
| Chat | Admin only |
| Management | Admin only. Organizations, their farms, fields and zones, their accounts, and all devices with their zones, whichever organization is selected |
| Settings | Organization (admin only), language, dark or light theme, logout |

The fuzzy editor is described in [FUZZY_TRIGGERS_GUIDE.md](../../docs/FUZZY_TRIGGERS_GUIDE.md).

## Rules

- **Limits.** A value equal to a limit already counts as crossed, the same as in the backend (`features/sensors/limits.ts`).
- **Last known value.** Each sensor keeps its newest value, whatever order readings arrive in. A dash means that no value was received.
- **Lost connection.** A banner appears, values are shown muted and alarm banners are hidden, because the values are no longer live. The socket tries again every 3 seconds.
- **Live data.** The graph shows the last hour. New readings are added in batches every 0.5 seconds.
- **History.** Hour, day, week, month, year or custom dates. The graph uses averages from the backend when available, otherwise a thinned-out set of readings. It breaks where the device was silent.
- **Locations.** A device stands in a zone, shown as farm / field / zone. The location filter above the devices appears once a farm exists.
- **Moving a device.** It loses its zone. Its past readings and its own limits move with it. A device linked with another one by a rule cannot be moved until that rule is changed.
- **Starting and stopping data.** The switch sends a command to the board. An error is shown if the command is not confirmed. The state is kept only until the page is reloaded; after that the data is shown as started.

## Data

| Source | Used for |
|---|---|
| `GET /api/devices`, `/api/devices/:id/sensors` | Devices and sensors |
| `GET /api/data`, `/api/data/:id`, `/api/data/:id/:sensor`, `/api/latest/:id` | Readings |
| `GET /api/data/:id/aggregate`, `/api/data/:id/trigger-events` | Averages and events in history |
| `/api/triggers/...` | Limits, fuzzy settings and preview |
| `GET /api/locations` | Farms, fields and zones |
| `/api/admin/...`, `/api/devices/:id/lifecycle`, `/api/devices/provisioning-tokens` | Management |
| `/ws/telemetry`, `/ws/devices` | Live readings and device status |
| `/ws/admin/chat` | Chat |

Every request carries the session token. `X-Organization-ID` is sent when an organization is selected, except from Management. A `401` response logs the user out.

The browser stores the session, the selected organization, the language and the theme in `localStorage`. The selected device, tab and period are not stored.

## Known limits

- Live mode loads the whole history of a device, not just the last hour. Loading gets slower as data grows, and requests stop after 10 seconds.
- The dashboard page still loads and holds most of the data itself. See the [migration plan](../../docs/architecture/frontend-migration-plan.md).
