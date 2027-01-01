import type { Farm } from '../../types/location'

export type ZonePlace = { zoneId: number; organizationId: number; path: string; farmId: number; fieldId: number }

/** Every zone with the full path that leads to it. */
export function listZones(farms: Farm[]): ZonePlace[] {
  return farms.flatMap((farm) => farm.fields.flatMap((field) => field.zones.map((zone) => ({
    zoneId: zone.id,
    organizationId: farm.organizationId,
    path: `${farm.name} / ${field.name} / ${zone.name}`,
    farmId: farm.id,
    fieldId: field.id,
  }))))
}

/** Empty shows everything, 'none' devices without a zone, otherwise the level and its ID, like 'farm:3'. */
export type LocationFilterValue = '' | 'none' | `${'farm' | 'field' | 'zone'}:${number}`

export type LocationOption = { value: LocationFilterValue; label: string }

export function locationOptions(farms: Farm[]): LocationOption[] {
  return farms.flatMap((farm) => [
    { value: `farm:${farm.id}` as const, label: farm.name },
    ...farm.fields.flatMap((field) => [
      { value: `field:${field.id}` as const, label: `${farm.name} / ${field.name}` },
      ...field.zones.map((zone) => ({ value: `zone:${zone.id}` as const, label: `${farm.name} / ${field.name} / ${zone.name}` })),
    ]),
  ])
}

export function matchesLocation(filter: LocationFilterValue, place: ZonePlace | undefined): boolean {
  if (filter === '') return true
  if (filter === 'none') return !place
  return place !== undefined && [`farm:${place.farmId}`, `field:${place.fieldId}`, `zone:${place.zoneId}`].includes(filter)
}
