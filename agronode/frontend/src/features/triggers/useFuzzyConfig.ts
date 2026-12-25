import { useEffect, useState } from 'react'
import type { FuzzyTrigger } from '../../entities/trigger/fuzzy'
import { fetchSensorTriggerByDeviceId } from './api'

type State = {
  status: 'loading' | 'ready' | 'failed'
  config: FuzzyTrigger | null
  targetDeviceId: string
}

/** Loads the stored rules. A sensor without a trigger uses the target chosen for the new one. */
export function useFuzzyConfig(deviceId: string, sensorId: string, newRuleTarget: string): State {
  const [state, setState] = useState<State>({ status: 'loading', config: null, targetDeviceId: newRuleTarget })

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const trigger = await fetchSensorTriggerByDeviceId(deviceId, sensorId)
        if (!active) return
        setState({ status: 'ready', config: trigger?.fuzzyConfig ?? null, targetDeviceId: trigger?.targetDeviceId ?? newRuleTarget })
      } catch {
        if (active) setState((previous) => ({ ...previous, status: 'failed' }))
      }
    }
    void load()
    return () => { active = false }
  }, [deviceId, sensorId, newRuleTarget])

  return state
}
