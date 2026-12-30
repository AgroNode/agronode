import { useMemo, useState } from 'react'
import type { Farm } from '../../types/location'
import { listZones, locationOptions, matchesLocation, type LocationFilterValue, type ZonePlace } from './locations'

export function useLocationFilter(farms: Farm[]) {
  const [selected, setFilter] = useState<LocationFilterValue>('')
  const places = useMemo(() => new Map<number | undefined, ZonePlace>(listZones(farms).map((place) => [place.zoneId, place])), [farms])
  // A location that was deleted, or belongs to another organization, no longer hides devices.
  const isKnown = farms.length > 0 && (selected === 'none' || locationOptions(farms).some(({ value }) => value === selected))
  const filter = isKnown ? selected : ''
  return {
    filter,
    setFilter,
    placeOf: (zoneId: number | undefined) => places.get(zoneId),
    matches: (zoneId: number | undefined) => matchesLocation(filter, places.get(zoneId)),
  }
}
