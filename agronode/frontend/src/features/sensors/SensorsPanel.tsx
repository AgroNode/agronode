import { RelativeTime } from '../../components/RelativeTime'
import { useI18n } from '../../i18n'
import type { TriggerListItem } from '../../types/telemetry'
import type { SensorSnapshot } from '../telemetry/readings'
import { formatNumber, formatRange, formatSensorLabel, getSensorUnit } from './format'
import { limitState } from './limits'

type Props = {
  sensors: string[]
  snapshot: SensorSnapshot
  triggers: Record<string, TriggerListItem>
  onTelemetry: (sensorId: string) => void
  onTrigger: (sensorId: string) => void
  onToggleStream: (sensorId: string) => void
  isStreaming: (sensorId: string) => boolean
  sendingSensorId: string
}

export function SensorsPanel({
  sensors, snapshot, triggers, onTelemetry, onTrigger, onToggleStream, isStreaming, sendingSensorId,
}: Props) {
  const { t } = useI18n()
  if (sensors.length === 0) return <NoSensors />

  return (
    <section className="stack-small">
      <h2>{t('sensorsTab.title')}</h2>
      <p className="muted">{t('sensorsTab.copy')}</p>
      <table className="table sensors-table">
        <thead>
          <tr>
            <th scope="col">{t('trigger.sensor')}</th>
            <th scope="col">{t('sensorsTab.current')}</th>
            <th scope="col">{t('sensorsTab.range')}</th>
            <th scope="col">{t('sensorsTab.lastReading')}</th>
            <th scope="col">{t('sensorsTab.stream')}</th>
            <th scope="col">{t('sensorsTab.open')}</th>
          </tr>
        </thead>
        <tbody>
          {sensors.map((sensorId) => {
            const label = formatSensorLabel(sensorId)
            const reading = snapshot[sensorId]
            const trigger = triggers[sensorId]
            const streaming = isStreaming(sensorId)
            const alarm = reading !== undefined && limitState(reading.value, trigger) !== 'ok'
            return (
              <tr key={sensorId}>
                <th scope="row">{label}<span className="sensor-id">{sensorId}</span></th>
                <td className="cell-value">
                  <span className={alarm ? 'value value-alarm' : 'value'}>{reading ? formatNumber(reading.value) : '–'}</span>
                  {' '}<span className="muted">{getSensorUnit(sensorId)}</span>
                </td>
                <td className="cell-range">
                  {formatRange(trigger?.min, trigger?.max, sensorId) || <span className="muted">{t('range.none')}</span>}
                </td>
                <td className="cell-last">
                  {!streaming ? t('sensorsTab.stopped') : reading ? <RelativeTime timestamp={reading.at} /> : t('sensorsTab.noReading')}
                </td>
                <td className="cell-switch">
                  <button
                    type="button"
                    role="switch"
                    className="switch"
                    aria-checked={streaming}
                    aria-label={t('sensorsTab.streamFor', { sensor: label })}
                    disabled={sendingSensorId === sensorId}
                    onClick={() => onToggleStream(sensorId)}
                  >
                    <span className="switch-track"><span className="switch-knob" /></span>
                    <span className="switch-text">
                      {sendingSensorId === sensorId ? t('common.sending') : streaming ? t('sensorsTab.on') : t('sensorsTab.off')}
                    </span>
                  </button>
                </td>
                <td className="cell-links">
                  <button type="button" className="link" aria-label={`${t('sensorsTab.graph')}, ${label}`} onClick={() => onTelemetry(sensorId)}>
                    {t('sensorsTab.graph')}
                  </button>
                  <button type="button" className="link" aria-label={`${t('limits.link')}, ${label}`} onClick={() => onTrigger(sensorId)}>
                    {t('limits.link')}
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

export function NoSensors() {
  const { t } = useI18n()
  return (
    <section className="empty">
      <h2>{t('sensorsTab.none')}</h2>
      <p>{t('sensorsTab.noneHint')}</p>
    </section>
  )
}
