import { translate, type TranslationKey } from '../../i18n'

const SENSOR_NAMES: Record<string, TranslationKey> = {
  temperature: 'sensor.temperature',
  'dht11-temp': 'sensor.temperature',
  humidity: 'sensor.humidity',
  'dht11-humidity': 'sensor.humidity',
  humidity_dht11: 'sensor.humidity',
  soil_moisture: 'sensor.soilMoisture',
  signal_strength: 'sensor.signalStrength',
  battery: 'sensor.battery',
}

export function formatSensorLabel(sensorKey: string): string {
  if (sensorKey === 'co2') return 'CO₂'
  if (Object.hasOwn(SENSOR_NAMES, sensorKey)) return translate(SENSOR_NAMES[sensorKey])

  return sensorKey
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

/** Like formatSensorLabel, but adds the id when another sensor on the device has the same name. */
export function formatSensorOption(sensorKey: string, sensors: string[]): string {
  const label = formatSensorLabel(sensorKey)
  const ambiguous = sensors.some((other) => other !== sensorKey && formatSensorLabel(other) === label)
  return ambiguous ? `${label} (${sensorKey})` : label
}

export function getSensorUnit(sensorKey: string): string {
  if (sensorKey === 'temperature' || sensorKey === 'dht11-temp') return '°C'
  if (sensorKey === 'humidity' || sensorKey === 'humidity_dht11' || sensorKey === 'dht11-humidity') return '%'
  if (sensorKey === 'soil_moisture') return '%'
  if (sensorKey === 'signal_strength') return 'dBm'
  if (sensorKey === 'co2') return 'ppm'
  return ''
}

/** At most one decimal, without a trailing zero. */
export function formatNumber(value: number): string {
  return String(Number(value.toFixed(1)))
}

export function withUnit(value: number | string, sensorKey: string): string {
  const unit = getSensorUnit(sensorKey)
  const text = typeof value === 'number' ? formatNumber(value) : value
  return unit ? `${text} ${unit}` : text
}

/** A limit exactly as it was set; rounding could reverse a narrow range. */
export function formatLimit(value: number, sensorKey: string): string {
  return withUnit(String(value), sensorKey)
}

/** Short text for the allowed range, for example "18 do 30 °C" or "do 1000 ppm". */
export function formatRange(min: number | undefined, max: number | undefined, sensorKey: string): string {
  if (min !== undefined && max !== undefined) return translate('range.between', { min, max: formatLimit(max, sensorKey) })
  if (max !== undefined) return translate('range.to', { max: formatLimit(max, sensorKey) })
  if (min !== undefined) return translate('range.from', { min: formatLimit(min, sensorKey) })
  return ''
}
