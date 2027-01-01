import { useQuery } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import type { OrganizationSummary } from '../../types/organization'
import { fetchLocations, locationsQueryKey } from '../locations'
import type { SensorSnapshots } from '../telemetry/readings'
import { fetchOverview } from './api'
import { DeviceState } from './DeviceState'
import { mapZones } from './map'
import { ZoneMapPanel } from './ZoneMapPanel'
import { currentDevices, groupByZone, type DeviceNow } from './zones'

/** Also brings in new devices and changed limits, which the live connection does not send. */
const REFRESH_MS = 60_000

type Props = {
  scope: number | undefined
  /** Named next to farms while devices of several organizations are shown. */
  organizations: OrganizationSummary[]
  live: SensorSnapshots
  statuses: Record<string, string>
  isStale: boolean
  onOpenDevice: (deviceId: string) => void
  /** Only for administrators. */
  onManage?: () => void
}

export function ZonesPanel({ scope, organizations, live, statuses, isStale, onOpenDevice, onManage }: Props) {
  const { t } = useI18n()
  const locations = useQuery({ queryKey: locationsQueryKey(scope), queryFn: () => fetchLocations() })
  const overview = useQuery({ queryKey: ['overview', scope ?? null], queryFn: fetchOverview, refetchInterval: REFRESH_MS })

  if (!locations.data || !overview.data) {
    if (!locations.isError && !overview.isError) return <p role="status">{t('overview.loading')}</p>
    return (
      <div role="alert" className="notice notice-danger alarm">
        <p>{t('manage.loadFailed')}</p>
        <button type="button" className="button" onClick={() => { void locations.refetch(); void overview.refetch() }}>{t('manage.retry')}</button>
      </div>
    )
  }

  const farms = locations.data
  const devices = currentDevices(overview.data, live, statuses)
  const { inZone, withoutZone } = groupByZone(farms, devices)
  const alarms = devices.reduce((sum, { alarmCount }) => sum + alarmCount, 0)
  const offline = devices.filter(({ isOnline }) => !isOnline).length
  const organizationName = (id: number) => (scope === undefined && organizations.length > 1 ? organizations.find((item) => item.id === id)?.name : undefined)
  const cards = (items: DeviceNow[]) => items.map((device) => <DeviceState key={device.deviceId} device={device} onOpen={onOpenDevice} />)

  return (
    <div className={isStale ? 'zones stale' : 'zones'}>
      {devices.length > 0 && (
        <p>
          <span className={alarms > 0 ? 'state-alarm' : 'state-ok'}>{alarms > 0 ? t('zones.alarms', { n: alarms }) : t('zones.noAlarms')}</span>
          <span className="muted">{`, ${t('zones.offline', { n: offline, all: devices.length })}`}</span>
        </p>
      )}
      <ZoneMapPanel key={scope ?? 'all'} zones={mapZones(farms)} devices={devices} canEdit={onManage !== undefined} onOpenDevice={onOpenDevice} />
      {inZone.size === 0 && (
        <div className="stack-small">
          <p className="muted">{t('zones.none')}</p>
          {onManage && <button type="button" className="button align-start" onClick={onManage}>{t('manage.title')}</button>}
        </div>
      )}
      {farms.map((farm) => (
        <section key={farm.id} className="stack">
          <h2>{farm.name}{organizationName(farm.organizationId) && <span className="sensor-id">{organizationName(farm.organizationId)}</span>}</h2>
          {farm.fields.length === 0 && <p className="muted">{t('zones.empty')}</p>}
          {farm.fields.map((field) => (
            <section key={field.id} className="stack-small">
              <h3>{field.name}</h3>
              {field.zones.length === 0 ? <p className="muted">{t('zones.empty')}</p> : (
                <ul className="zone-grid">
                  {field.zones.map((zone) => {
                    const zoneDevices = inZone.get(zone.id) ?? []
                    return (
                      <li key={zone.id} className={zoneDevices.some(({ alarmCount }) => alarmCount > 0) ? 'zone zone-alarm' : 'zone'}>
                        <h4>{zone.name}</h4>
                        {zoneDevices.length === 0 ? <p className="muted">{t('zones.noDevices')}</p> : cards(zoneDevices)}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          ))}
        </section>
      ))}
      {withoutZone.length > 0 && (
        <section className="stack">
          <h2>{t('location.none')}</h2>
          <ul className="zone-grid">
            {withoutZone.map((device) => <li key={device.deviceId} className={device.alarmCount > 0 ? 'zone zone-alarm' : 'zone'}>{cards([device])}</li>)}
          </ul>
        </section>
      )}
    </div>
  )
}
