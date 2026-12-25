import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

let server
let model
let validate
let format

before(async () => {
  server = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
  format = await server.ssrLoadModule('/src/features/sensors/format.ts')
  model = await server.ssrLoadModule('/src/features/triggers/fuzzyModel.ts')
  validate = (await server.ssrLoadModule('/src/features/triggers/fuzzyValidation.ts')).validateFuzzyConfig
})

after(async () => { await server?.close() })

const zone = (sensor, name, type, parameters) => ({ sensor, name, type, parameters })
const zones = [zone('co2', 'high', 'right_shoulder', [1000, 1400]), zone('temp', 'warm', 'right_shoulder', [20, 30])]
const rule = (conditions, operator = 'AND', action = { type: 'activate', value: 1 }) => ({ name: 'r', conditions, operator, action })
const both = [{ sensor: 'co2', membership: 'high' }, { sensor: 'temp', membership: 'warm' }]

test('strength is the lowest degree for AND and the highest for OR', () => {
  const inputs = { co2: 1240, temp: 22 }
  assert.ok(Math.abs(model.ruleStrength(rule(both), zones, inputs) - 0.2) < 1e-9)
  assert.ok(Math.abs(model.ruleStrength(rule(both, 'OR'), zones, inputs) - 0.6) < 1e-9)
  assert.equal(model.ruleStrength(rule(both), zones, { co2: 1240 }), 0)
  assert.equal(model.ruleStrength(rule([]), zones, inputs), 0)
})

test('a condition must use a zone of its own sensor', () => {
  const config = (conditions) => ({ membershipFunctions: zones, rules: [rule(conditions)] })
  assert.deepEqual(validate(config(both)).errors, [])
  const crossed = validate(config([{ sensor: 'temp', membership: 'high' }]))
  assert.equal(crossed.errors.length, 1)
  assert.deepEqual(crossed.invalidRuleConditionIndexes, { 0: [0] })
})

test('validation reports empty numbers, wrong order, duplicates and bad URLs', () => {
  const bad = validate({
    membershipFunctions: [
      zone('co2', 'a', 'triangle', [NaN, 1, 2]), zone('co2', 'a', 'triangle', [3, 2, 4]), zone('co2', 's', 'sigmoid', [1, NaN]),
    ],
    rules: [rule([{ sensor: 'co2', membership: 'a' }], 'AND', { type: 'http', value: NaN, url: 'ftp://x' })],
  })
  assert.deepEqual(bad.invalidMfParamIndexesMap, { 0: [0], 1: [0, 1], 2: [1] })
  assert.deepEqual(bad.invalidMfIndexes, [1])
  assert.deepEqual(bad.invalidRuleActionIndexes, [0])
  assert.deepEqual(bad.invalidRuleUrlIndexes, [0])
})

test('older configurations without a sensor belong to the trigger sensor', () => {
  const text = JSON.stringify({
    membershipFunctions: [{ name: 'low', type: 'triangle', parameters: [0, 1, 2] }],
    rules: [{ name: 'r', conditions: [{ sensor: '', membership: 'low' }], action: { type: 'http', value: 1, url: 'https://x.test', headers: { a: 'b' } } }],
  })
  const parsed = model.parseFuzzyConfig(text, 'co2')
  assert.equal(parsed.membershipFunctions[0].sensor, 'co2')
  assert.equal(parsed.rules[0].conditions[0].sensor, 'co2')
  assert.deepEqual(parsed.rules[0].action.headers, { a: 'b' })
  assert.deepEqual(validate(parsed).errors, [])
  for (const broken of ['', '{', '[]', '{}', '{"membershipFunctions":[{}],"rules":[]}', '{"membershipFunctions":[],"rules":[{"name":"r"}]}']) {
    assert.equal(model.parseFuzzyConfig(broken, 'co2'), null, broken)
  }
})

test('dragging keeps parameters valid', () => {
  const scale = [0, 100]
  for (const type of ['triangle', 'trapezoid', 'left_shoulder', 'right_shoulder', 'gaussian', 'bell', 'sigmoid']) {
    let current = zone('x', 'z', type, model.defaultParameters(type, ...scale))
    for (const { parameter } of model.zoneHandles(current)) {
      for (const target of [-50, 0, 33.3, 150]) {
        current = { ...current, parameters: model.dragParameter(current, parameter, target, scale) }
        assert.deepEqual(validate({ membershipFunctions: [current], rules: [] }).errors, [], `${type} ${parameter} ${target}`)
      }
    }
  }
})

test('triangles with equal parameters behave as in the backend', () => {
  const degree = (parameters, x) => model.zoneDegree(zone('x', 'z', 'triangle', parameters), x)
  assert.equal(degree([0, 0, 10], 5), 0.5)
  assert.equal(degree([0, 0, 10], 0), 0)
  assert.equal(degree([0, 10, 10], 5), 0.5)
  assert.equal(degree([0, 10, 10], 10), 0)
  assert.deepEqual([4, 5, 6].map((x) => degree([5, 5, 5], x)), [0, 1, 0])
  assert.deepEqual(validate({ membershipFunctions: [zone('x', 'z', 'triangle', [5, 5, 5])], rules: [] }).errors, [])
})

test('an action with a value of the wrong type is not accepted', () => {
  const parse = (extra) => model.parseFuzzyConfig(JSON.stringify({
    membershipFunctions: zones, rules: [rule(both, 'AND', { type: 'http', value: 1, url: 'https://x.test', ...extra })],
  }), 'co2')
  assert.ok(parse({ body: '{}', method: 'POST', headers: { a: 'b' } }))
  for (const extra of [{ body: {} }, { method: 1 }, { url: 1 }, { headers: { a: 1 } }, { headers: ['a'] }, { headers: null }]) {
    assert.equal(parse(extra), null, JSON.stringify(extra))
  }
})

test('limits are shown exactly as set', () => {
  const range = format.formatRange(1.01, 1.02, 'co2')
  assert.ok(range.includes('1.01') && range.includes('1.02 ppm'), range)
  assert.ok(format.formatRange(undefined, 0.25, 'co2').includes('0.25 ppm'))
  assert.equal(format.withUnit(21.349, 'temperature'), '21.3 °C')
})

test('dragging between close neighbours changes nothing', () => {
  const narrow = zone('x', 'z', 'triangle', [1, 1.01, 1.02])
  for (const target of [0, 1.01, 40]) assert.deepEqual(model.dragParameter(narrow, 1, target, [0, 50]), [1, 1.01, 1.02])
  assert.deepEqual(model.dragParameter(narrow, 2, 40, [0, 50]), [1, 1.01, 40])
})

test('names of nearby zones go to separate rows', () => {
  assert.deepEqual(model.labelRows([{ name: 'nisko', left: 11 }, { name: 'umjereno', left: 44 }, { name: 'visoko', left: 85 }]), [0, 0, 0])
  assert.deepEqual(model.labelRows([{ name: 'nisko', left: 43 }, { name: 'umjereno', left: 44 }, { name: 'visoko', left: 45 }]), [0, 1, 2])
  assert.deepEqual(model.labelRows([]), [])
})
