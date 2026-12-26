import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

let server
let getTriggerTransitions
let seedTriggerState

before(async () => {
  server = await createServer({
    configFile: false,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  })
  ;({ getTriggerTransitions, seedTriggerState } = await server.ssrLoadModule('/src/features/telemetry/triggerTransitions.ts'))
})

after(async () => {
  await server?.close()
})

test('emits threshold activation once and recovery after crossing back', () => {
  const state = {}
  const triggers = { temperature: { sensorId: 'temperature', min: 10, max: 30, targetDeviceId: 'relay' } }
  const reading = (value) => ({
    deviceId: 'esp',
    createdAt: '2026-01-01T00:00:00Z',
    sensors: { temperature: value },
  })

  assert.deepEqual(getTriggerTransitions(reading(10), triggers, state).map(({ type, limitType, targetDeviceId }) =>
    ({ type, limitType, targetDeviceId })), [{ type: 'activation', limitType: 'min', targetDeviceId: 'relay' }])
  assert.deepEqual(getTriggerTransitions(reading(9), triggers, state), [])
  assert.deepEqual(getTriggerTransitions(reading(15), triggers, state).map(({ type, limitType }) =>
    ({ type, limitType })), [{ type: 'recovery', limitType: 'min' }])
  assert.deepEqual(getTriggerTransitions(reading(30), triggers, state).map(({ type, limitType }) =>
    ({ type, limitType })), [{ type: 'activation', limitType: 'max' }])
  assert.deepEqual(getTriggerTransitions(reading(29), triggers, state).map(({ type, limitType }) =>
    ({ type, limitType })), [{ type: 'recovery', limitType: 'max' }])
})

test('ignores readings without a configured sensor and keeps sensor states independent', () => {
  const state = {}
  const triggers = {
    temperature: { sensorId: 'temperature', max: 30 },
    humidity: { sensorId: 'humidity', min: 20 },
  }
  const reading = { deviceId: 'esp', createdAt: '2026-01-01T00:00:00Z', sensors: { humidity: 10 } }
  assert.deepEqual(getTriggerTransitions(reading, triggers, state).map((event) => event.sensor), ['humidity'])
  assert.deepEqual(state, { humidity: { min: true, max: false } })
})

test('an alarm that was already active is not reported as new', () => {
  const triggers = { co2: { sensorId: 'co2', max: 1000 } }
  const run = (known, ...values) => {
    const state = {}
    return values.flatMap((co2) => {
      const reading = { deviceId: 'esp', createdAt: '2026-01-01T00:00:00Z', sensors: { co2 } }
      seedTriggerState(reading, triggers, state, known)
      return getTriggerTransitions(reading, triggers, state).map((event) => event.type)
    })
  }
  assert.deepEqual(run({ co2: 1200 }, 1210, 900, 1100), ['recovery', 'activation'])
  assert.deepEqual(run({}, 1210, 1220), [])
  assert.deepEqual(run({ co2: 900 }, 1210), ['activation'])
})
