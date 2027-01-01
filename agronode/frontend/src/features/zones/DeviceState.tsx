import { RelativeTime } from '../../components/RelativeTime'
import { useI18n } from '../../i18n'
import { formatLimit, formatSensorOption, withUnit } from '../sensors/format'
import type { DeviceNow, SensorNow } from './zones'

export function DeviceState({ device, onOpen }: { device: DeviceNow; onOpen: (deviceId: string) => void }) {
  const { t } = useI18n()
  const ids = device.sensors.map(({ sensorId }) => sensorId)
  return (
    <div className="zone-device">
      <button type="button" className="link" onClick={() => onOpen(device.deviceId)}>{device.deviceId}</button>
      <p className="sensor-id">
        <span className={device.isOnline ? 'state-ok' : undefined}>{t(device.isOnline ? 'device.online' : 'device.offline')}</span>
        {', '}
        {device.lastReadingAt ? <RelativeTime timestamp={device.lastReadingAt} /> : t('zones.noReadings')}
      </p>
      <dl>{device.sensors.map((sensor) => <SensorValue key={sensor.sensorId} sensor={sensor} label={formatSensorOption(sensor.sensorId, ids)} />)}</dl>
    </div>
  )
}

function SensorValue({ sensor, label }: { sensor: SensorNow; label: string }) {
  const { t } = useI18n()
  const { sensorId, value, min, max, state } = sensor
  return (
    <div>
      <dt>{label}</dt>
      <dd className={state === 'ok' ? undefined : 'value-alarm'}>
        {value === undefined ? '–' : withUnit(value, sensorId)}
        {state !== 'ok' && (
          <span className="zone-limit">
            {state === 'above' ? t('limits.above', { max: formatLimit(max!, sensorId) }) : t('limits.below', { min: formatLimit(min!, sensorId) })}
          </span>
        )}
      </dd>
    </div>
  )
}
