import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

let server
let locations

before(async () => {
  server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
  locations = await server.ssrLoadModule('/src/features/locations/locations.ts')
})
after(async () => { await server?.close() })

// The same ID on different levels must not be mixed up.
const farms = [
  { id: 1, organizationId: 7, name: 'Home', fields: [
    { id: 2, name: 'Greenhouse 1', zones: [{ id: 3, name: 'A' }, { id: 1, name: 'B' }] },
    { id: 4, name: 'Empty', zones: [] },
  ] },
  { id: 3, organizationId: 8, name: 'Hill', fields: [{ id: 1, name: 'Greenhouse 1', zones: [{ id: 2, name: 'A' }] }] },
]

test('zones carry their full path and organization', () => {
  assert.deepEqual(locations.listZones(farms).map(({ zoneId, organizationId, path }) => [zoneId, organizationId, path]), [
    [3, 7, 'Home / Greenhouse 1 / A'],
    [1, 7, 'Home / Greenhouse 1 / B'],
    [2, 8, 'Hill / Greenhouse 1 / A'],
  ])
})

test('options list every level, also empty ones', () => {
  assert.deepEqual(locations.locationOptions(farms).map(({ value }) => value),
    ['farm:1', 'field:2', 'zone:3', 'zone:1', 'field:4', 'farm:3', 'field:1', 'zone:2'])
})

test('a filter matches everything below its level', () => {
  const zones = locations.listZones(farms)
  const shown = (filter) => zones.filter((place) => locations.matchesLocation(filter, place)).map(({ zoneId }) => zoneId)
  assert.deepEqual(shown(''), [3, 1, 2])
  assert.deepEqual(shown('farm:1'), [3, 1])
  assert.deepEqual(shown('field:1'), [2])
  assert.deepEqual(shown('zone:1'), [1])
  assert.deepEqual(shown('none'), [])
  assert.equal(locations.matchesLocation('none', undefined), true)
  assert.equal(locations.matchesLocation('', undefined), true)
  assert.equal(locations.matchesLocation('farm:1', undefined), false)
})
