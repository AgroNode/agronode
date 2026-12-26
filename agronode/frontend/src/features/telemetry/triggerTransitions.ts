import type { TelemetryReading, TriggerListItem } from '../../types/telemetry'
import { getReadingSensorValues } from './readings'

export type TriggerEvent = {
  id: string
  deviceId: string
  targetDeviceId: string
  sensor: string
  type: 'activation' | 'recovery'
  limitType: 'min' | 'max'
  value: number
  threshold: number
  timestamp: string
}

export type TriggerActivationState = Record<string, { min: boolean; max: boolean }>

export function getTriggerTransitions(
  reading: TelemetryReading,
  triggers: Record<string, TriggerListItem>,
  state: TriggerActivationState,
): TriggerEvent[] {
  const values = getReadingSensorValues(reading)
  const events: TriggerEvent[] = []

  for (const [sensor, trigger] of Object.entries(triggers)) {
    const value = values[sensor]
    if (value === undefined) continue

    const previous = state[sensor] ?? { min: false, max: false }
    const next = { ...previous }
    for (const limitType of ['min', 'max'] as const) {
      const threshold = trigger[limitType]
      if (threshold === undefined) continue
      const active = limitType === 'min' ? value <= threshold : value >= threshold
      if (active !== previous[limitType]) {
        const type = active ? 'activation' : 'recovery'
        events.push({
          id: `${reading.deviceId}-${sensor}-${limitType}-${type}-${reading.createdAt}`,
          deviceId: reading.deviceId,
          targetDeviceId: trigger.targetDeviceId ?? reading.deviceId,
          sensor,
          type,
          limitType,
          value,
          threshold,
          timestamp: reading.createdAt,
        })
      }
      next[limitType] = active
    }
    state[sensor] = next
  }
  return events
}

/**
 * Sets the starting state of sensors seen for the first time, so that only a crossing
 * that happens from now on is reported, not an alarm that was already active.
 */
export function seedTriggerState(
  reading: TelemetryReading,
  triggers: Record<string, TriggerListItem>,
  state: TriggerActivationState,
  knownValues: Record<string, number>,
): void {
  const sensors: Record<string, number> = {}
  for (const [sensor, value] of Object.entries(getReadingSensorValues(reading))) {
    if (triggers[sensor] && !state[sensor]) sensors[sensor] = knownValues[sensor] ?? value
  }
  if (Object.keys(sensors).length > 0) getTriggerTransitions({ ...reading, sensors }, triggers, state)
}
