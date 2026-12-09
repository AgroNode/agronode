import type { QueryClient } from '@tanstack/react-query'
import { fetchDevices, fetchSensorsByDeviceId } from '../devices'
import type { DeviceSensor } from '../../types/telemetry'
import {
  fetchAllTelemetry,
  fetchTelemetryByDeviceId,
  fetchTelemetryByDeviceIdAndSensorId,
  type DateFilterPeriod,
} from './api'
import { mergeTelemetryReadings } from './readings'

export type DashboardTelemetryFilter = {
  scope: number | undefined
  deviceId: string
  sensorId: string
  mode: 'live' | 'history'
  period: DateFilterPeriod
  startDate?: string
  endDate?: string
}

export async function loadDashboardTelemetry(
  queryClient: QueryClient,
  filter: DashboardTelemetryFilter,
  isActive: () => boolean,
) {
  const { scope, deviceId, sensorId, mode, period, startDate, endDate } = filter
  const scopeKey = scope ?? null
  const devices = await queryClient.fetchQuery({
    queryKey: ['devices', scopeKey],
    queryFn: fetchDevices,
  })
  if (!isActive()) return null

  let sensors: DeviceSensor[] = []
  if (deviceId) {
    try {
      sensors = await queryClient.fetchQuery({
        queryKey: ['sensors', scopeKey, deviceId],
        queryFn: () => fetchSensorsByDeviceId(deviceId),
      })
    } catch {
      console.warn('Failed to load device sensors')
    }
  }
  if (!isActive()) return null
  const sensorIds = [...new Set(sensors.map((sensor) => sensor.sensorId.trim()).filter(Boolean))]

  const readings = await queryClient.fetchQuery({
    queryKey: ['telemetry', scopeKey, deviceId, sensorId, mode, period, startDate ?? null, endDate ?? null, sensorIds],
    queryFn: async () => {
      if (!deviceId) return fetchAllTelemetry()
      if (sensorId !== 'all') return fetchTelemetryByDeviceIdAndSensorId(deviceId, sensorId)
      if (mode === 'history' && period) {
        const filtered = await fetchTelemetryByDeviceId(deviceId, { period, startDate, endDate })
        if (sensorIds.length === 0) return filtered
        const ids = new Set(sensorIds)
        return filtered.filter((reading) => reading.sensorId ? ids.has(reading.sensorId) : false)
      }
      if (sensorIds.length > 0) {
        const perSensor = await Promise.all(sensorIds.map((id) => fetchTelemetryByDeviceIdAndSensorId(deviceId, id)))
        return mergeTelemetryReadings(perSensor.flat())
      }
      return fetchTelemetryByDeviceId(deviceId, mode === 'live' ? { period: 'hour' } : undefined)
    },
  })
  if (!isActive()) return null
  return { devices, sensors, readings }
}
