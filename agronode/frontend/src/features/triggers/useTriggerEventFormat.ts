import { getLocaleTag, useI18n } from '../../i18n'
import { formatSensorLabel, getSensorUnit } from '../sensors/format'
import type { TriggerEvent } from '../telemetry/triggerTransitions'

export function useTriggerEventFormat() {
  const { t } = useI18n()
  const formatTime = (timestamp: string) => {
    const parsed = new Date(timestamp)
    return Number.isNaN(parsed.getTime()) ? timestamp : parsed.toLocaleTimeString(getLocaleTag())
  }
  const describe = (event: TriggerEvent) => {
    const params = {
      sensor: formatSensorLabel(event.sensor),
      limit: event.limitType === 'max' ? t('events.above') : t('events.below'),
      value: event.value,
      unit: getSensorUnit(event.sensor),
      threshold: event.threshold,
    }
    return event.type === 'activation' ? t('events.alert', params) : t('events.normalized', params)
  }
  return { formatTime, describe }
}
