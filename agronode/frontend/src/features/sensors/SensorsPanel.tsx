import { useI18n } from '../../i18n'

type Props = {
  deviceId: string
  sensors: string[]
  formatSensorLabel: (sensorId: string) => string
  onTelemetry: (sensorId: string) => void
  onTrigger: (sensorId: string) => void
  onToggleStream: (sensorId: string) => void
  isStreaming: (sensorId: string) => boolean
  sendingSensorId: string
}

export function SensorsPanel({
  deviceId, sensors, formatSensorLabel, onTelemetry, onTrigger, onToggleStream, isStreaming, sendingSensorId,
}: Props) {
  const { t } = useI18n()
  return (
    <section className="dashboard-tab-panel">
      <section className="dashboard-card dashboard-card-soft">
        <p className="dashboard-card-eyebrow">{t('sensorsTab.eyebrow')}</p>
        <h2 className="dashboard-card-title">{t('sensorsTab.title')}</h2>
        <p className="dashboard-card-copy">{t('sensorsTab.copy')}</p>
      </section>
      {!deviceId && <p className="dashboard-message">{t('sensorsTab.pickDevice')}</p>}
      {deviceId && sensors.length === 0 && <p className="dashboard-message">{t('sensorsTab.none')}</p>}
      {deviceId && sensors.length > 0 && (
        <section className="dashboard-card">
          <table className="trigger-table">
            <thead>
              <tr>
                <th>{t('sensorsTab.sensorId')}</th>
                <th>{t('sensorsTab.name')}</th>
                <th>{t('sensorsTab.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {sensors.map((sensorId) => (
                <tr key={sensorId}>
                  <td>{sensorId}</td>
                  <td>{formatSensorLabel(sensorId)}</td>
                  <td className="trigger-actions-cell">
                    <button type="button" onClick={() => onTelemetry(sensorId)}>{t('sensorsTab.telemetry')}</button>
                    <button type="button" onClick={() => onTrigger(sensorId)}>{t('sensorsTab.trigger')}</button>
                    <button type="button" onClick={() => onToggleStream(sensorId)} disabled={sendingSensorId === sensorId}>
                      {sendingSensorId === sensorId
                        ? t('common.sending')
                        : isStreaming(sensorId) ? t('sensorsTab.stopData') : t('sensorsTab.startData')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </section>
  )
}
