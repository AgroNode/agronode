import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

let server
let zones
let map

before(async () => {
  server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
  zones = await server.ssrLoadModule('/src/features/zones/zones.ts')
  map = await server.ssrLoadModule('/src/features/zones/map.ts')
})
after(async () => { await server?.close() })

const loaded = [{
  deviceId: 'esp',
  zoneId: 3,
  status: 'offline',
  sensors: [{ sensorId: 'co2' }, { sensorId: 'temperature', value: 25, at: '2026-01-01T10:00:00Z', max: 30 }],
}]

test('a newer live value replaces the loaded one and raises the alarm', () => {
  const [device] = zones.currentDevices(loaded, { esp: { temperature: { value: 30, at: '2026-01-01T10:00:05Z' }, humidity: { value: 50, at: '2026-01-01T10:00:01Z' } } }, { esp: 'online' })
  assert.equal(device.isOnline, true)
  assert.equal(device.alarmCount, 1)
  assert.equal(device.lastReadingAt, '2026-01-01T10:00:05Z')
  assert.deepEqual(device.sensors.map(({ sensorId, value, state }) => [sensorId, value, state]),
    [['co2', undefined, 'ok'], ['temperature', 30, 'above'], ['humidity', 50, 'ok']])
})

test('an older live value and a missing status keep the loaded state', () => {
  const [device] = zones.currentDevices(loaded, { esp: { temperature: { value: 99, at: '2026-01-01T09:00:00Z' } } }, {})
  assert.equal(device.isOnline, false)
  assert.equal(device.alarmCount, 0)
  assert.equal(device.sensors[1].value, 25)
})

test('devices are grouped by zone; an unknown zone counts as none', () => {
  const farms = [{ id: 1, organizationId: 1, name: 'F', fields: [{ id: 2, name: 'G', zones: [{ id: 3, name: 'A' }, { id: 4, name: 'B' }] }] }]
  const { inZone, withoutZone } = zones.groupByZone(farms, [{ deviceId: 'a', zoneId: 3 }, { deviceId: 'b' }, { deviceId: 'c', zoneId: 99 }])
  assert.deepEqual([...inZone].map(([id, devices]) => [id, devices.map(({ deviceId }) => deviceId)]), [[3, ['a']], [4, []]])
  assert.deepEqual(withoutZone.map(({ deviceId }) => deviceId), ['b', 'c'])
})

test('the middle of a zone is the center of its area', () => {
  const { lat, lon } = map.centerOf([[44, 18], [44, 18.001], [44, 18.002], [44.002, 18.002], [44.002, 18]])
  assert.ok(Math.abs(lat - 44.001) < 1e-9 && Math.abs(lon - 18.001) < 1e-9)
  assert.deepEqual(map.centerOf([[1, 1], [2, 2], [3, 3]]), { lat: 2, lon: 2 })
})

test('GPS wins over the zone, devices in one place stand side by side, the rest is reported', () => {
  const farms = [{ id: 1, organizationId: 1, name: 'F', fields: [{ id: 2, name: 'G', zones: [{ id: 3, name: 'A', boundary: [[0, 0], [0, 2], [2, 2], [2, 0]] }, { id: 4, name: 'B' }] }] }]
  const gps = { lat: 44, lon: 18 }
  const devices = [{ deviceId: 'gps', zoneId: 3, gps }, { deviceId: 'one', zoneId: 3 }, { deviceId: 'two', zoneId: 3 }, { deviceId: 'undrawn', zoneId: 4 }, { deviceId: 'loose' }]
  const { placed, missing } = map.placeDevices(map.mapZones(farms), devices)
  assert.deepEqual(placed.map(({ device, position, source, index, count }) => [device.deviceId, position, source, index, count]),
    [['gps', gps, 'gps', 0, 1], ['one', { lat: 1, lon: 1 }, 'zone', 0, 2], ['two', { lat: 1, lon: 1 }, 'zone', 1, 2]])
  assert.deepEqual(missing.map(({ deviceId }) => deviceId), ['undrawn', 'loose'])
})
