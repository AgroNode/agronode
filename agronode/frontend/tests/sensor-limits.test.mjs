import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hourTrend, limitState, sensorScale, violationStart } from '../src/features/sensors/limits.ts'
import { mergeSensorSnapshots, recentValues } from '../src/features/telemetry/readings.ts'
import { detectGaps, keyTarget, nearestPoint, timeSpan } from '../src/charts/chartData.ts'

test('a value equal to the limit is out of range, as in the backend', () => {
  assert.equal(limitState(30, { max: 30 }), 'above')
  assert.equal(limitState(10, { min: 10, max: 30 }), 'below')
  assert.equal(limitState(0, { min: -5, max: 5 }), 'ok')
  assert.equal(limitState(1e9, undefined), 'ok')
})

test('violation start is known only when the crossing was observed', () => {
  const samples = (values) => values.map((value, time) => ({ time, value }))
  assert.equal(violationStart(samples([5, 11, 5, 12, 13]), { max: 10 }), 3)
  assert.equal(violationStart(samples([12, 13]), { max: 10 }), undefined)
  assert.equal(violationStart(samples([12, 5]), { max: 10 }), undefined)
  assert.equal(violationStart([], { max: 10 }), undefined)
  assert.equal(violationStart(samples([5, 12, -1, -2]), { min: 0, max: 10 }), 2)
  assert.equal(violationStart(samples([-1, 12]), { min: 0, max: 10 }), 1)
})

test('the scale follows the unit and widens to fit any value', () => {
  assert.deepEqual(sensorScale('%', [45, 60]), [0, 100])
  const [coldLo, coldHi] = sensorScale('°C', [-12])
  assert.ok(coldLo <= -12 && coldHi >= 50)
  for (const values of [[7], [0], [-3, 4], [0.001, 0.002], [5e6]]) {
    const [lo, hi] = sensorScale('', values)
    assert.ok(lo < hi && Math.min(...values) >= lo && Math.max(...values) <= hi, String(values))
  }
  assert.deepEqual(sensorScale('', [NaN]), [0, 100])
})

test('the hourly trend averages buckets and ignores older samples', () => {
  const now = 10 * 3600_000
  const trend = hourTrend([
    { time: now - 2 * 3600_000, value: 999 },
    { time: now - 3599_000, value: 1 },
    { time: now - 3598_000, value: 3 },
    { time: now, value: 10 },
  ], now)
  assert.deepEqual(trend, [{ time: 0, value: 2 }, { time: 19, value: 10 }])
})

test('a snapshot keeps the newest value whatever order readings arrive in', () => {
  const reading = (minute, value) => ({ deviceId: 'esp', createdAt: `2026-01-01T00:0${minute}:00Z`, sensors: { co2: value } })
  const snapshots = mergeSensorSnapshots({}, [reading(2, 20), reading(1, 10)])
  assert.deepEqual(snapshots.esp.co2, { value: 20, at: '2026-01-01T00:02:00Z' })
  assert.equal(mergeSensorSnapshots(snapshots, [reading(3, 30)]).esp.co2.value, 30)
})

test('gaps break the line and have no value under the cursor', () => {
  const minute = 60_000
  const { points, gaps } = detectGaps([0, 1, 2, 60, 61].map((i) => ({ time: i * minute, value: i })))
  assert.deepEqual(gaps, [{ from: 2 * minute, to: 60 * minute }])
  assert.equal(points.filter((point) => point.value === null).length, 1)
  assert.equal(nearestPoint(points, gaps, 30 * minute), null)
  assert.equal(nearestPoint(points, gaps, 61 * minute).value, 61)
})

test('one moment still gives the chart a time span', () => {
  const point = (time) => ({ time, value: 1 })
  assert.equal(timeSpan([]), null)
  assert.equal(timeSpan([[], []]), null)
  assert.deepEqual(timeSpan([[point(10), point(30)], [], [point(5)]]), [5, 30])
  const [from, to] = timeSpan([[point(1e9)], [point(1e9)]])
  assert.ok(from < 1e9 && to > 1e9 && to - 1e9 === 1e9 - from)
})

test('keys move between points and stop at the ends', () => {
  const press = (key, index) => keyTarget(key, index, 30)
  assert.deepEqual(['ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', 'Home', 'End'].map((key) => press(key, 15)), [14, 16, 5, 25, 0, 29])
  assert.equal(press('ArrowLeft', 0), 0)
  assert.equal(press('PageUp', 25), 29)
  assert.equal(press('Tab', 3), null)
  assert.equal(keyTarget('End', 0, 0), null)
})

test('a rule combines only values measured within five minutes', () => {
  const at = (minutes) => new Date(Date.UTC(2026, 0, 1) + minutes * 60_000).toISOString()
  const snapshot = { co2: { value: 1, at: at(10) }, near: { value: 2, at: at(5) }, newer: { value: 3, at: at(11) }, old: { value: 4, at: at(4.9) } }
  assert.deepEqual(recentValues(snapshot, 'co2'), { co2: 1, near: 2, newer: 3 })
  assert.deepEqual(recentValues(snapshot, 'unknown'), {})
})
