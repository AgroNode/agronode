import type { Farm } from '../../types/location'
import type { Position } from '../../types/map'
import { limitState, type Limits, type LimitState } from '../sensors/limits'
import type { SensorSnapshots } from '../telemetry/readings'

/** Answer of GET /api/overview. */
export type DeviceOverview = {
  deviceId: string
  zoneId?: number
  status: string
  gps?: Position
  sensors: (Limits & { sensorId: string; value?: number; at?: string })[]
}

export type SensorNow = Limits & { sensorId: string; value?: number; at?: string; state: LimitState }
export type DeviceNow = { deviceId: string; zoneId?: number; gps?: Position; isOnline: boolean; lastReadingAt?: string; alarmCount: number; sensors: SensorNow[] }

/** Puts live readings and statuses over the loaded state; the newer value of each sensor wins. */
export function currentDevices(loaded: DeviceOverview[], live: SensorSnapshots, statuses: Record<string, string>): DeviceNow[] {
  return loaded.map((device) => {
    const liveValues = live[device.deviceId] ?? {}
    const known = new Set(device.sensors.map(({ sensorId }) => sensorId))
    const all = [...device.sensors, ...Object.keys(liveValues).filter((id) => !known.has(id)).map((sensorId) => ({ sensorId }) as DeviceOverview['sensors'][number])]
    const sensors = all.map((sensor): SensorNow => {
      const update = liveValues[sensor.sensorId]
      const isNewer = update && (!sensor.at || new Date(update.at) >= new Date(sensor.at))
      const { value, at } = isNewer ? update : sensor
      return { ...sensor, value, at, state: value === undefined ? 'ok' : limitState(value, sensor) }
    })
    return {
      deviceId: device.deviceId,
      zoneId: device.zoneId,
      gps: device.gps,
      isOnline: (statuses[device.deviceId] ?? device.status) === 'online',
      lastReadingAt: sensors.reduce<string | undefined>((latest, { at }) => (at && (!latest || new Date(at) > new Date(latest)) ? at : latest), undefined),
      alarmCount: sensors.filter(({ state }) => state !== 'ok').length,
      sensors,
    }
  })
}

/** Devices by zone. A device whose zone is not in the list counts as one without a zone. */
export function groupByZone(farms: Farm[], devices: DeviceNow[]): { inZone: Map<number, DeviceNow[]>; withoutZone: DeviceNow[] } {
  const inZone = new Map<number, DeviceNow[]>(farms.flatMap((farm) => farm.fields.flatMap((field) => field.zones.map((zone) => [zone.id, []]))))
  const withoutZone: DeviceNow[] = []
  for (const device of devices) {
    const group = device.zoneId === undefined ? undefined : inZone.get(device.zoneId)
    ;(group ?? withoutZone).push(device)
  }
  return { inZone, withoutZone }
}
