import { useI18n } from '../../i18n'
import { formatSensorOption } from './format'

type Props = {
  sensors: string[]
  selectedSensors: string[]
  onToggleSensor: (sensorKey: string) => void
}

export function SensorVisibilitySelector({ sensors, selectedSensors, onToggleSensor }: Props) {
  const { t } = useI18n()
  return (
    <div role="group" aria-label={t('sensors.visibility')} className="check-list">
      {sensors.map((sensorKey) => (
        <label key={sensorKey} className="check">
          <input type="checkbox" checked={selectedSensors.includes(sensorKey)} onChange={() => onToggleSensor(sensorKey)} />
          {formatSensorOption(sensorKey, sensors)}
        </label>
      ))}
    </div>
  )
}
