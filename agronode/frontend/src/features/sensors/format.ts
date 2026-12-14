export function formatSensorLabel(sensorKey: string): string {
  if (sensorKey === 'co2') return 'CO₂'
  if (sensorKey === 'dht11-temp') return 'DHT11 Temp'
  if (sensorKey === 'dht11-humidity' || sensorKey === 'humidity_dht11') return 'DHT11 Humidity'
  if (sensorKey === 'signal_strength') return 'Signal Strength'

  return sensorKey
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function getSensorUnit(sensorKey: string): string {
  if (sensorKey === 'temperature' || sensorKey === 'dht11-temp') return '°C'
  if (sensorKey === 'humidity' || sensorKey === 'humidity_dht11' || sensorKey === 'dht11-humidity') return '%'
  if (sensorKey === 'signal_strength') return 'dBm'
  if (sensorKey === 'co2') return 'ppm'
  return ''
}
