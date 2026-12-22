# AgroNode MCP Server (.NET 10)

MCP server built on the official C# SDK (`ModelContextProtocol.AspNetCore`) that calls the existing Go backend REST API.
Transports: stdio (default) and Streamable HTTP (stateless, `POST /mcp`). The SDK negotiates the protocol version with the client.

## Layout

```
AgroNode.Mcp.sln
src/
  AgroNode.Mcp.Server          MCP host, tools (Tools/), SDK adapter (Mcp/), security (Security/)
  AgroNode.Mcp.Application     services + gateway abstractions (Devices, Telemetry, Assistant)
  AgroNode.Mcp.Infrastructure  backend API client, auth, LLM clients, configuration, DI
tests/
  UnitTests                    Application services (fakes)
  IntegrationTests             API client (stub HTTP backend), stdio and HTTP server, config
```

References: Server -> Application, Infrastructure; Infrastructure -> Application.

## Tools

`get_devices`, `get_device_status`, `get_latest_telemetry`, `get_telemetry_history` (read-only), `ask_llm` (optional, `AGRONODE_MCP_LLM_ENABLED=true`).
`get_telemetry_history` returns the newest 200 readings unless `limit` (max 5000) is given.
Command tools are blocked unless `AGRONODE_MCP_ALLOW_COMMANDS=true`; none exist yet.

## Configuration (env vars override `appsettings.json`)

| Variable | Purpose |
|---|---|
| `AGRONODE_MCP_REST_BASE_URL` | Backend URL (default `http://localhost:8080`) |
| `AGRONODE_MCP_ORGANIZATION_ID` | Sent as `X-Organization-ID` |
| `AGRONODE_MCP_API_TOKEN` | Static bearer token, or |
| `AGRONODE_MCP_LOGIN_EMAIL` / `AGRONODE_MCP_LOGIN_PASSWORD` | Login via `POST /api/auth/login`. No default password: in Docker Compose set these, `FRONTEND_LOGIN_PASSWORD` or a token |
| `AGRONODE_MCP_ALLOW_COMMANDS` | Enable command tools (default false) |
| `AGRONODE_MCP_TRANSPORT` | `http` for Streamable HTTP, otherwise stdio |
| `AGRONODE_MCP_HTTP_HOST` / `AGRONODE_MCP_HTTP_PORT` | HTTP bind address (default `127.0.0.1:8090`) |
| `AGRONODE_MCP_HTTP_TOKEN` | Bearer token required on `/mcp`; without it the server only starts on a loopback address |

## Run / test

```bash
dotnet run --project src/AgroNode.Mcp.Server
dotnet test AgroNode.Mcp.sln
docker compose up -d --build   # from repo root; includes agronode-mcp
```

## Backend gaps

- No irrigation-activation or alert endpoints exist, so `IrrigationTools`/`AlertTools` are not implemented.
