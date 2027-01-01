import { httpClient } from '../../api/httpClient'
import type { Corner } from '../../types/map'
import type { DeviceOverview } from './zones'

export async function fetchOverview(): Promise<DeviceOverview[]> {
  return (await httpClient.get<DeviceOverview[]>('/api/overview')).data
}

/** Null takes the zone off the map. */
export async function saveBoundary(zoneId: number, boundary: Corner[] | null): Promise<void> {
  await httpClient.put(`/api/admin/zones/${zoneId}/boundary`, { boundary }, { unscoped: true })
}
