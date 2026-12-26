import { useI18n } from '../../i18n'
import { formatLimit, formatSensorLabel } from '../sensors/format'
import type { TriggerEvent } from '../telemetry/triggerTransitions'

export function formatClock(time: string | number, locale: string): string {
  const parsed = new Date(time)
  return Number.isNaN(parsed.getTime())
    ? String(time)
    : parsed.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
}

export function useTriggerEventFormat() {
  const { t, locale } = useI18n()
  const describe = (event: TriggerEvent) => {
    const sensor = formatSensorLabel(event.sensor)
    if (event.type === 'recovery') return t('events.normalized', { sensor })
    return t(event.limitType === 'max' ? 'events.above' : 'events.below', {
      sensor, threshold: formatLimit(event.threshold, event.sensor),
    })
  }
  return { formatTime: (timestamp: string) => formatClock(timestamp, locale), describe }
}
