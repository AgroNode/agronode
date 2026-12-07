import assert from 'node:assert/strict'
import { test } from 'node:test'
import { downsampleData, getReadingSensorValues, mergeLiveReadings, mergeTelemetryReadings } from '../src/features/telemetry/readings.ts'

test('extracts sensor values with legacy fallbacks', () => {
  const base = { deviceId: 'esp', createdAt: '2026-01-01T00:00:00Z' }
  assert.deepEqual(getReadingSensorValues({ ...base, sensors: { soil: 2 }, temperature: 4 }), { soil: 2 })
  assert.deepEqual(getReadingSensorValues({ ...base, temperature: 20, humidity: 50 }), { temperature: 20, humidity: 50 })
  assert.deepEqual(getReadingSensorValues({ ...base, sensorId: 'dht11-humidity', humidity: 50 }), { 'dht11-humidity': 50 })
})

test('deduplicates per device, sensor and timestamp and orders newest first', () => {
  const readings = [
    { deviceId: 'esp', sensorId: 'a', createdAt: '2026-01-01T00:00:00Z', sensors: { a: 1 } },
    { deviceId: 'esp', sensorId: 'b', createdAt: '2026-01-02T00:00:00Z' },
    { deviceId: 'esp', sensorId: 'a', createdAt: '2026-01-01T00:00:00Z', sensors: { a: 2 } },
  ]
  assert.deepEqual(mergeTelemetryReadings(readings), [readings[1], readings[2]])
})

test('downsampling preserves first and last readings', () => {
  const readings = Array.from({ length: 300 }, (_, i) => ({
    deviceId: 'esp',
    createdAt: new Date(i * 1000).toISOString(),
  }))
  const sampled = downsampleData(readings, 'hour')
  assert.equal(sampled[0], readings[0])
  assert.equal(sampled.at(-1), readings.at(-1))
  assert.ok(sampled.length < readings.length)
  assert.equal(downsampleData(readings.slice(0, 100), 'hour').length, 100)
})

test('live batches retain distinct sensors at the same timestamp and prune old readings', () => {
  const timestamp = '2026-01-02T00:00:00Z'
  const first = { deviceId: 'esp', sensorId: 'temperature', createdAt: timestamp, sensors: { temperature: 20 } }
  const second = { deviceId: 'esp', sensorId: 'humidity', createdAt: timestamp, sensors: { humidity: 50 } }
  const old = { deviceId: 'esp', sensorId: 'temperature', createdAt: '2026-01-01T00:00:00Z' }
  const result = mergeLiveReadings([old, first], [second, second], '2026-01-01T23:00:00Z')
  assert.equal(result.length, 2)
  assert.deepEqual(result.map((reading) => reading.sensorId).sort(), ['humidity', 'temperature'])
})
