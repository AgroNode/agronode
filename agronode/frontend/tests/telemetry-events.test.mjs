import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isDeviceStatusEvent, isTelemetryReading } from '../src/features/telemetry/events.ts'

test('accepts telemetry matching the backend response', () => {
  assert.equal(isTelemetryReading({
    deviceId: 'esp32',
    sensorId: 'temperature',
    createdAt: '2026-01-01T00:00:00Z',
    temperature: 22.5,
    humidity: null,
    sensors: { temperature: 22.5 },
  }), true)
})

test('rejects malformed telemetry fields', () => {
  const valid = { deviceId: 'esp32', createdAt: '2026-01-01T00:00:00Z' }
  for (const invalid of [
    null,
    { ...valid, sensorId: 1 },
    { ...valid, sensors: { temperature: '22' } },
    { ...valid, sensors: [] },
    { ...valid, meta: { rssi: 'weak' } },
    { ...valid, temperature: NaN },
  ]) {
    assert.equal(isTelemetryReading(invalid), false)
  }
})

test('validates device status events', () => {
  const event = {
    deviceId: 'esp32',
    oldStatus: 'offline',
    newStatus: 'online',
    eventType: 'device.online',
    timestamp: '2026-01-01T00:00:00Z',
  }
  assert.equal(isDeviceStatusEvent(event), true)
  assert.equal(isDeviceStatusEvent({ ...event, newStatus: 1 }), false)
})
