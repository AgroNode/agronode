import type { Farm } from '../../types/location'
import type { Corner, Position } from '../../types/map'
import { listZones } from '../locations/locations'
import type { DeviceNow } from './zones'

export type MapZone = { id: number; name: string; path: string; boundary?: Corner[] }
/** `gps` is the place the device sent; `zone` stands for the middle of its zone. */
export type MapDevice = { device: DeviceNow; position: Position; source: 'gps' | 'zone'; /** Place in a row of devices at the same point. */ index: number; count: number }

export function mapZones(farms: Farm[]): MapZone[] {
  const zones = new Map(farms.flatMap((farm) => farm.fields.flatMap((field) => field.zones.map((zone) => [zone.id, zone] as const))))
  return listZones(farms).map(({ zoneId, path }) => ({ id: zoneId, name: zones.get(zoneId)!.name, path, boundary: zones.get(zoneId)!.boundary }))
}

/** Center of the area, not of the corners, so many corners on one side do not pull it there. */
export function centerOf(boundary: Corner[]): Position {
  const [originLat, originLon] = boundary[0]
  let area = 0
  let lat = 0
  let lon = 0
  boundary.forEach((corner, index) => {
    const next = boundary[(index + 1) % boundary.length]
    // Measured from the first corner, otherwise small zones lose precision.
    const [y1, x1, y2, x2] = [corner[0] - originLat, corner[1] - originLon, next[0] - originLat, next[1] - originLon]
    const cross = x1 * y2 - x2 * y1
    area += cross
    lat += (y1 + y2) * cross
    lon += (x1 + x2) * cross
  })
  if (Math.abs(area) < 1e-14) {
    const average = (part: 0 | 1) => boundary.reduce((sum, corner) => sum + corner[part], 0) / boundary.length
    return { lat: average(0), lon: average(1) }
  }
  return { lat: originLat + lat / (3 * area), lon: originLon + lon / (3 * area) }
}

/** Devices without GPS stand in the middle of their drawn zone; the rest cannot be shown. */
export function placeDevices(zones: MapZone[], devices: DeviceNow[]): { placed: MapDevice[]; missing: DeviceNow[] } {
  const boundaries = new Map(zones.map(({ id, boundary }) => [id, boundary]))
  const missing: DeviceNow[] = []
  const groups = new Map<string, Omit<MapDevice, 'index' | 'count'>[]>()
  for (const device of devices) {
    const boundary = device.zoneId === undefined ? undefined : boundaries.get(device.zoneId)
    const position = device.gps ?? (boundary && centerOf(boundary))
    if (!position) {
      missing.push(device)
      continue
    }
    const key = `${position.lat},${position.lon}`
    groups.set(key, [...(groups.get(key) ?? []), { device, position, source: device.gps ? 'gps' : 'zone' }])
  }
  return { placed: [...groups.values()].flatMap((group) => group.map((item, index) => ({ ...item, index, count: group.length }))), missing }
}
