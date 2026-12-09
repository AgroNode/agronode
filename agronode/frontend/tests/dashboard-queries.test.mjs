import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { createServer } from 'vite'

let server
let loadDashboardTelemetry
let httpClient
let originalWindow
const storage = new Map()
const requests = []

before(async () => {
  originalWindow = globalThis.window
  globalThis.window = {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  }
  server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  })
  ;({ loadDashboardTelemetry } = await server.ssrLoadModule('/src/features/telemetry/dashboardQueries.ts'))
  ;({ httpClient } = await server.ssrLoadModule('/src/api/httpClient.ts'))
  httpClient.defaults.adapter = async (config) => {
    requests.push({ url: config.url, scope: config.headers.get('X-Organization-ID') })
    let data
    if (config.url === '/api/devices') {
      data = [{ deviceId: 'esp', status: 'online' }]
    } else if (config.url === '/api/devices/esp/sensors') {
      data = [{ sensorId: 'temperature' }, { sensorId: 'humidity' }]
    } else if (config.url === '/api/data/esp/temperature') {
      data = [{ deviceId: 'esp', sensorId: 'temperature', createdAt: '2026-01-01T00:00:00Z' }]
    } else if (config.url === '/api/data/esp/humidity') {
      data = [{ deviceId: 'esp', sensorId: 'humidity', createdAt: '2026-01-01T00:00:00Z' }]
    } else if (config.url?.startsWith('/api/data/esp?')) {
      data = [
        { deviceId: 'esp', sensorId: 'temperature', createdAt: '2026-01-01T00:00:00Z' },
        { deviceId: 'esp', sensorId: 'other', createdAt: '2026-01-01T00:00:00Z' },
      ]
    } else {
      throw new Error(`Unexpected request: ${config.url}`)
    }
    return { data, status: 200, statusText: 'OK', headers: {}, config }
  }
})

after(async () => {
  await server?.close()
  globalThis.window = originalWindow
})

function filter(overrides = {}) {
  return { scope: 1, deviceId: 'esp', sensorId: 'all', mode: 'live', period: 'hour', ...overrides }
}

test('loads and merges each sensor and keeps scope in query keys', async () => {
  requests.length = 0
  storage.set('agronode.organization-scope', '1')
  const client = new QueryClient()
  const result = await loadDashboardTelemetry(client, filter(), () => true)
  assert.equal(result.readings.length, 2)
  assert.deepEqual(result.readings.map((item) => item.sensorId).sort(), ['humidity', 'temperature'])
  assert.ok(requests.every((request) => request.scope === '1'))
  assert.ok(client.getQueryData(['devices', 1]))
  assert.equal(client.getQueryData(['devices', 2]), undefined)
  client.clear()
})

test('history filters readings to registered sensors and includes dates in cache key', async () => {
  const client = new QueryClient()
  const result = await loadDashboardTelemetry(client, filter({
    mode: 'history', period: 'custom', startDate: '2026-01-01', endDate: '2026-01-02',
  }), () => true)
  assert.deepEqual(result.readings.map((item) => item.sensorId), ['temperature'])
  const query = client.getQueryCache().find({ queryKey: ['telemetry', 1], exact: false })
  assert.equal(query.queryKey[5], 'custom')
  assert.equal(query.queryKey[6], '2026-01-01')
  client.clear()
})

test('stale scope load stops before starting additional requests', async () => {
  requests.length = 0
  const client = new QueryClient()
  const result = await loadDashboardTelemetry(client, filter(), () => false)
  assert.equal(result, null)
  assert.deepEqual(requests.map((request) => request.url), ['/api/devices'])
  client.clear()
})
