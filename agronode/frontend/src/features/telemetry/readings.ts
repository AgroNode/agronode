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
