# AgroNode Frontend

Dashboard for live sensor values, history, limits and fuzzy automation. React 19, TypeScript, Vite, TanStack Query and Recharts. It talks to the backend over REST and WebSocket, never directly to MQTT.

## Run

Needs Node.js 22.13+ and a running backend.

```bash
cd agronode/frontend
npm ci
cp .env.example .env
npm run dev          # http://localhost:5173
```

To run the whole system in Docker, see the [main README](../../README.md#quick-start). Login accounts are described [there too](../../README.md#frontend-login).

| Command | Purpose |
|---|---|
| `npm test` | Unit tests in `tests/` |
| `npm run lint` | ESLint |
| `npm run build` | Type check and production build in `dist/` |

Run all three before committing.

## Settings

Vite writes these into the bundle, so rebuild after changing them.

| Variable | Meaning |
|---|---|
| `VITE_API_BASE_URL` | Backend address, also used for WebSocket. Default: `http://localhost:8080` |
| `VITE_DEFAULT_LOGIN_EMAIL` | Optional: fills in the email on the login page |
| `VITE_MAP_TILE_URL` | Optional: another map background, like `https://tiles.example.com/{z}/{x}/{y}.png`. Default: OpenStreetMap |
| `VITE_MAP_ATTRIBUTION` | Source shown on that map (HTML) |

`Dockerfile` serves the build with `vite preview` for local use. `Dockerfile.prod` serves it with nginx on port 8080 and requires `VITE_API_BASE_URL`.

## Code

| Folder in `src/` | Content |
|---|---|
| `app/` | Routes and providers |
| `pages/` | Login page and dashboard |
| `features/` | One folder per area: auth, devices, sensors, telemetry, triggers, organizations, admin-chat |
| `charts/` | Telemetry graph and its calculations |
| `components/` | Shared parts such as alarms, dialog and settings |
| `shared/realtime/` | WebSocket connection with automatic reconnect |
| `i18n/locales/` | Texts in Bosnian, English, German, Spanish, French and Turkish |
| `tokens.css`, `App.css` | Colors and fonts, and all other styles |

A new text needs a key in every file in `i18n/locales/`; the build fails if one is missing.

## More

- [How the interface works](docs/UI.md)
- [API](../backend/docs/API.md)
- [Fuzzy automation](../docs/FUZZY_TRIGGERS_GUIDE.md)
- [Troubleshooting](../docs/TROUBLESHOOTING.md)
