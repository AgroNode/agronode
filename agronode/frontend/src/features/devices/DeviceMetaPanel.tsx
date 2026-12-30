import { useI18n, type TranslationKey } from '../../i18n'
import type { DeviceMeta } from '../../types/telemetry'

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}

function rssiLabelKey(rssi: number): TranslationKey {
  if (rssi >= -50) return 'meta.rssi.excellent'
  if (rssi >= -60) return 'meta.rssi.good'
  if (rssi >= -70) return 'meta.rssi.fair'
  return 'meta.rssi.weak'
}

export function DeviceMetaPanel({ meta, type, location }: { meta: DeviceMeta | undefined; type: string; location: string | undefined }) {
  const { t, locale } = useI18n()
  const items: [label: string, value: string][] = []

  if (location) items.push([t('location.label'), location])
  if (meta?.rssi !== undefined) {
    items.push([t('meta.signal'), `${String(meta.rssi).replace('-', '−')} dBm, ${t(rssiLabelKey(meta.rssi)).toLocaleLowerCase(locale)}`])
  }
  if (meta?.fw) items.push([t('meta.firmware'), meta.fw])
  if (meta?.uptime !== undefined) items.push([t('meta.uptime'), formatUptime(meta.uptime)])
  if (meta?.ip) items.push([t('meta.ip'), meta.ip])
  if (type === 'publisher' || type === 'receiver') {
    items.push([t('common.type'), t(type === 'publisher' ? 'device.publisher' : 'device.receiver')])
  }
  if (items.length === 0) return null

  return (
    <section className="device-meta">
      <h2>{t('device.label')}</h2>
      <dl>
        {items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  )
}
