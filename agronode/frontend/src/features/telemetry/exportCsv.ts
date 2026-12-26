import type { TelemetryAggregate, TelemetryReading } from '../../types/telemetry'
import { groupSamples } from './readings'

type Cell = string | number

function csvCell(value: Cell): string {
  const text = String(value)
  return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text
}

function downloadCsv(filename: string, rows: Cell[][]) {
  const content = rows.map((row) => row.map(csvCell).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

type Options = {
  deviceId: string
  sensors: string[]
  readings: TelemetryReading[]
  /** Given for history, where the graph shows interval averages. */
  aggregate: TelemetryAggregate | null
}

export function exportTelemetryCsv({ deviceId, sensors, readings, aggregate }: Options) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  if (aggregate && aggregate.buckets.length > 0) {
    const rows: Cell[][] = [['time', 'sensor', 'min', 'max', 'avg', 'count']]
    for (const bucket of aggregate.buckets) {
      for (const sensor of sensors) {
        const stat = bucket.sensors[sensor]
        if (stat) rows.push([bucket.time, sensor, stat.min, stat.max, stat.avg, stat.count])
      }
    }
    downloadCsv(`${deviceId}-aggregate-${stamp}.csv`, rows)
    return
  }

  const samples = groupSamples(readings)
  const rows: Cell[][] = [['time', 'sensor', 'value']]
  for (const sensor of sensors) {
    for (const { time, value } of samples[sensor] ?? []) rows.push([new Date(time).toISOString(), sensor, value])
  }
  downloadCsv(`${deviceId}-telemetry-${stamp}.csv`, rows)
}
