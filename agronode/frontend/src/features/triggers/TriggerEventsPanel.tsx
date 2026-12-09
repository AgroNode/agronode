import { useI18n } from '../../i18n'
import type { TriggerEvent } from '../telemetry/triggerTransitions'
import { useTriggerEventFormat } from './useTriggerEventFormat'

type Props = {
  activeEvent: TriggerEvent | null
  events: TriggerEvent[]
}

export function TriggerEventsPanel({ activeEvent, events }: Props) {
  const { t } = useI18n()
  const { formatTime, describe } = useTriggerEventFormat()
  return (
    <section className="trigger-events-panel dashboard-card">
      <div className="trigger-panel-header">
        <div>
          <p className="dashboard-card-eyebrow">{t('events.eyebrow')}</p>
          <h2 className="trigger-title">{t('events.title')}</h2>
        </div>
      </div>

      {activeEvent ? (
        <div className="trigger-event-active">
          <p className="trigger-event-text">{describe(activeEvent)}</p>
          <p className="trigger-event-meta">
            {t('events.metaActive', { device: activeEvent.deviceId, time: formatTime(activeEvent.timestamp) })}
          </p>
        </div>
      ) : (
        <p className="dashboard-message">{t('events.noActive')}</p>
      )}

      <div className="trigger-event-history">
        <h3 className="trigger-list-title">{t('events.recent')}</h3>
        {events.length === 0 ? (
          <p className="dashboard-message">{t('events.none')}</p>
        ) : (
          <ul className="trigger-event-list">
            {events.map((event) => (
              <li key={event.id} className="trigger-event-item">
                <p className="trigger-event-text">{describe(event)}</p>
                <p className="trigger-event-meta">
                  {t('events.metaItem', { device: event.deviceId, time: formatTime(event.timestamp) })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
