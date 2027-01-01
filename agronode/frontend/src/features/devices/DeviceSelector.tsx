import type { ReactNode } from 'react'
import { useI18n } from '../../i18n'

type Props = {
  devices: string[]
  selectedDeviceId: string
  /** Highlighted only while the page shows the selected device. */
  isCurrentPage: boolean
  statuses: Record<string, string>
  /** Where the device stands; missing when it has no zone. */
  locations: Record<string, string>
  /** Above the list; it may hide all devices. */
  filter: ReactNode
  isFiltered: boolean
  /** Number of sensors out of range; limits are known only for the selected device. */
  alarmCount: number
  onChange: (deviceId: string) => void
}

export function DeviceSelector({ devices, selectedDeviceId, isCurrentPage, statuses, locations, filter, isFiltered, alarmCount, onChange }: Props) {
  const { t } = useI18n()
  return (
    <nav className="device-list" aria-label={t('device.list')}>
      <h2>{t('device.list')}</h2>
      {filter && <div className="device-filter">{filter}</div>}
      {devices.length === 0 && <p>{t(isFiltered ? 'location.empty' : 'device.none')}</p>}
      {devices.map((deviceId) => {
        const online = statuses[deviceId] === 'online'
        const alarm = deviceId === selectedDeviceId && alarmCount > 0
        return (
          <button
            key={deviceId}
            type="button"
            className="device"
            aria-current={isCurrentPage && deviceId === selectedDeviceId ? 'page' : undefined}
            onClick={() => onChange(deviceId)}
          >
            <span className="device-name">
              {deviceId}
              {locations[deviceId] && <span className="sensor-id">{locations[deviceId]}</span>}
            </span>
            <span className={`device-state ${alarm ? 'device-alarm' : online ? 'device-online' : ''}`}>
              {alarm
                ? t(alarmCount === 1 ? 'device.alarmOne' : 'device.alarmMany', { n: alarmCount })
                : online ? t('device.online') : t('device.offline')}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
