import { DeviceMetaPanel } from './DeviceMetaPanel'
import { useI18n } from '../../i18n'
import type { DeviceMeta } from '../../types/telemetry'

type Props = {
  selectedDeviceId: string
  sensorCount: number
  selectedDeviceStatus: string
  selectedDeviceType: string
  meta: DeviceMeta | undefined
}

export function OverviewPanel({
  selectedDeviceId, sensorCount, selectedDeviceStatus, selectedDeviceType, meta,
}: Props) {
  const { t } = useI18n()
  return (
    <section className="dashboard-tab-panel dashboard-overview-panel">
      <div className="dashboard-split-grid">
        <DeviceMetaPanel meta={meta} />

        <section className="dashboard-card dashboard-card-soft">
          <p className="dashboard-card-eyebrow">{t('overview.eyebrow')}</p>
          <h2 className="dashboard-card-title">{t('overview.title')}</h2>
          <p className="dashboard-card-copy">{t('overview.copy')}</p>
          <div className="dashboard-stat-row">
            <div>
              <span className="dashboard-stat-label">{t('overview.device')}</span>
              <strong className="dashboard-stat-value">{selectedDeviceId || t('overview.notSelected')}</strong>
            </div>
            <div>
              <span className="dashboard-stat-label">{t('overview.sensors')}</span>
              <strong className="dashboard-stat-value">{sensorCount}</strong>
            </div>
            <div>
              <span className="dashboard-stat-label">{t('common.status')}</span>
              <strong className={`dashboard-stat-value device-status-value device-status-${selectedDeviceStatus}`}>
                {selectedDeviceStatus}
              </strong>
            </div>
            <div>
              <span className="dashboard-stat-label">{t('common.type')}</span>
              <strong className="dashboard-stat-value">{selectedDeviceType}</strong>
            </div>
          </div>
        </section>
      </div>
    </section>
  )
}
