import { formatSensorLabel, limitState, violationStart, withUnit, type Limits, type Sample } from '../features/sensors'
import type { TriggerEvent } from '../features/telemetry'
import { formatClock, useTriggerEventFormat } from '../features/triggers'
import { useI18n } from '../i18n'

type BannerProps = {
  sensorId: string
  value: number
  trigger: Limits
  samples: Sample[]
  target: string
  onOpenGraph: (sensorId: string) => void
}

export function AlarmBanner({ sensorId, value, trigger, samples, target, onOpenGraph }: BannerProps) {
  const { t, locale } = useI18n()
  const isAbove = limitState(value, trigger) === 'above'
  const limit = isAbove ? trigger.max! : trigger.min!
  const difference = Math.abs(value - limit)
  const sensor = formatSensorLabel(sensorId)
  const since = violationStart(samples, trigger)

  const title = difference < 0.05
    ? t(isAbove ? 'alarm.atMax' : 'alarm.atMin', { sensor })
    : t(isAbove ? 'alarm.above' : 'alarm.below', { sensor, difference: withUnit(difference, sensorId) })

  return (
    <section aria-label={t('alarm.label')} className="notice notice-alarm alarm">
      <div>
        <p className="notice-title">{title}</p>
        <p>
          {since !== undefined && `${t('alarm.since', { time: formatClock(since, locale) })} `}
          {t('alarm.command', { target })}
        </p>
      </div>
      <button type="button" className="button button-on-alarm" onClick={() => onOpenGraph(sensorId)}>{t('alarm.openGraph')}</button>
    </section>
  )
}

type ToastProps = {
  event: TriggerEvent
  /** True while a modal menu covers the page. */
  inert: boolean
  onOpenGraph: (sensorId: string) => void
}

export function AlarmToast({ event, inert, onOpenGraph }: ToastProps) {
  const { t } = useI18n()
  const { formatTime, describe } = useTriggerEventFormat()
  return (
    <div role="status" inert={inert} className="toast notice-alarm">
      <p className="notice-title">{describe(event)}</p>
      <p>{event.deviceId}, {formatTime(event.timestamp)}. {t('alarm.command', { target: event.targetDeviceId })}</p>
      <button type="button" className="link" onClick={() => onOpenGraph(event.sensor)}>{t('alarm.openGraph')}</button>
    </div>
  )
}

export function ConnectionBanner({ lastReadingAt }: { lastReadingAt: string | undefined }) {
  const { t, locale } = useI18n()
  return (
    <section role="alert" className="notice notice-danger">
      <p className="notice-title">{t('connection.lost')}</p>
      <p>
        {lastReadingAt && `${t('connection.valuesFrom', { time: formatClock(lastReadingAt, locale) })} `}
        {t('connection.reconnecting')}
      </p>
    </section>
  )
}
