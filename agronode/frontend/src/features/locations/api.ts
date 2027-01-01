import { httpClient } from '../../api/httpClient'
import type { Farm } from '../../types/location'

export function locationsQueryKey(scope: number | undefined) {
  return ['locations', scope ?? null] as const
}

export async function fetchLocations(unscoped = false): Promise<Farm[]> {
  return (await httpClient.get<Farm[]>('/api/locations', { unscoped })).data
}
