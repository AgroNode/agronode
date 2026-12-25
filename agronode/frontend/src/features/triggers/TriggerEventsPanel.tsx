import { useI18n } from '../../i18n'
import type { TriggerEvent } from '../telemetry/triggerTransitions'
import { useTriggerEventFormat } from './useTriggerEventFormat'

export function TriggerEventsPanel({ events }: { events: TriggerEvent[] }) {
  const { t } = useI18n()
  const { formatTime, describe } = useTriggerEventFormat()
  return (
    <section className="events">
      <h2>{t('events.recent')}</h2>
      {events.length === 0 ? <p className="muted">{t('events.none')}</p> : (
        <ul>
          {events.map((event) => (
            <li key={event.id}>
              <time dateTime={event.timestamp}>{formatTime(event.timestamp)}</time>
              <span>
                {describe(event)}
                {event.type === 'activation' && `, ${t('events.command', { target: event.targetDeviceId })}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
