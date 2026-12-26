import type { TelemetryReading } from '../../types/telemetry'
import type { DateFilterPeriod } from './api'

export function getReadingSensorValues(reading: TelemetryReading): Record<string, number> {
  const readingSensors = reading.sensors ?? {}
  if (Object.keys(readingSensors).length > 0) return readingSensors

  const fallback: Record<string, number> = {}
  if (!reading.sensorId) {
    if (typeof reading.temperature === 'number') fallback.temperature = reading.temperature
    if (typeof reading.humidity === 'number') fallback.humidity = reading.humidity
    return fallback
  }

  if (
    (reading.sensorId === 'temperature' || reading.sensorId === 'dht11-temp') &&
    typeof reading.temperature === 'number'
  ) {
    fallback[reading.sensorId] = reading.temperature
  }
  if (
    (reading.sensorId === 'humidity' || reading.sensorId === 'humidity_dht11' ||
      reading.sensorId === 'dht11-humidity') &&
    typeof reading.humidity === 'number'
  ) {
    fallback[reading.sensorId] = reading.humidity
  }
  return fallback
}

export type SensorSnapshot = Record<string, { value: number; at: string }>
export type SensorSnapshots = Record<string, SensorSnapshot>

/** Keeps the newest value of every sensor, whatever order the readings arrive in. */
export function mergeSensorSnapshots(previous: SensorSnapshots, readings: TelemetryReading[]): SensorSnapshots {
  const next = { ...previous }
  for (const reading of readings) {
    const time = new Date(reading.createdAt).getTime()
    const snapshot = { ...next[reading.deviceId] }
    for (const [sensorId, value] of Object.entries(getReadingSensorValues(reading))) {
      const current = snapshot[sensorId]
      if (current && new Date(current.at).getTime() > time) continue
      snapshot[sensorId] = { value, at: reading.createdAt }
    }
    next[reading.deviceId] = snapshot
  }
  return next
}

/** Same as recentValueWindow in backend/internal/services/telemetry_service.go. */
const RECENT_VALUE_WINDOW_MS = 5 * 60 * 1000

/** The values that the backend would combine in a fuzzy rule when the given sensor reports. */
export function recentValues(snapshot: SensorSnapshot, sensorId: string): Record<string, number> {
  const own = snapshot[sensorId]
  if (!own) return {}
  const time = new Date(own.at).getTime()
  return Object.fromEntries(Object.entries(snapshot)
    .filter(([, { at }]) => Math.abs(new Date(at).getTime() - time) <= RECENT_VALUE_WINDOW_MS)
    .map(([id, { value }]) => [id, value]))
}

/** Values of each sensor in ascending time order. */
export function groupSamples(readings: TelemetryReading[]): Record<string, { time: number; value: number }[]> {
  const samples: Record<string, { time: number; value: number }[]> = {}
  for (const reading of readings) {
    const time = new Date(reading.createdAt).getTime()
    if (Number.isNaN(time)) continue
    for (const [sensorId, value] of Object.entries(getReadingSensorValues(reading))) {
      (samples[sensorId] ??= []).push({ time, value })
    }
  }
  for (const list of Object.values(samples)) list.sort((a, b) => a.time - b.time)
  return samples
}

export function mergeTelemetryReadings(readings: TelemetryReading[]): TelemetryReading[] {
  const deduplicatedByKey = new Map<string, TelemetryReading>()
  for (const reading of readings) {
    const key = `${reading.deviceId}:${reading.sensorId ?? 'na'}:${reading.createdAt}`
    deduplicatedByKey.set(key, reading)
  }
  return [...deduplicatedByKey.values()].sort(
    (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
  )
}

export function mergeLiveReadings(
  previous: TelemetryReading[],
  incoming: TelemetryReading[],
  cutoff: string,
): TelemetryReading[] {
  return mergeTelemetryReadings([...previous, ...incoming].filter((reading) => reading.createdAt >= cutoff))
}

export function downsampleData(data: TelemetryReading[], period: DateFilterPeriod): TelemetryReading[] {
  if (data.length <= 100) return data

  let targetSize: number
  switch (period) {
    case 'hour': targetSize = 60; break
    case 'day': targetSize = 96; break
    case 'week': targetSize = 168; break
    case 'month': targetSize = 120; break
    case 'year': targetSize = 365; break
    case 'custom': targetSize = 200; break
    default: targetSize = 100
  }
  if (data.length <= targetSize) return data

  const interval = Math.max(1, Math.floor(data.length / targetSize))
  const sampled: TelemetryReading[] = []
  for (let i = 0; i < data.length; i += interval) sampled.push(data[i])
  if (sampled[sampled.length - 1] !== data[data.length - 1]) {
    sampled.push(data[data.length - 1])
  }
  return sampled
}
