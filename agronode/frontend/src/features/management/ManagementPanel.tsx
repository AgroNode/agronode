import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import { fetchLocations } from '../locations'
import { fetchManagedDevices, fetchManagedOrganizations, type ManagedDevice } from './api'
import { DevicesSection } from './DevicesSection'
import { OrganizationsSection } from './OrganizationsSection'

type Props = {
  /** The dashboard keeps its own copy of organizations and devices. */
  onOrganizationsChanged: () => void
  onDeviceMoved: () => void
  onLocationsChanged: () => void
}

export function ManagementPanel({ onOrganizationsChanged, onDeviceMoved, onLocationsChanged }: Props) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const organizations = useQuery({ queryKey: ['management', 'organizations'], queryFn: fetchManagedOrganizations })
  const devices = useQuery({ queryKey: ['management', 'devices'], queryFn: fetchManagedDevices })
  const farms = useQuery({ queryKey: ['management', 'locations'], queryFn: () => fetchLocations(true) })

  const refresh = () => { void queryClient.invalidateQueries({ queryKey: ['management'] }) }

  return (
    <div className="management">
      {(organizations.isError || devices.isError || farms.isError) && (
        <div role="alert" className="notice notice-danger alarm">
          <p>{t('manage.loadFailed')}</p>
          <button type="button" className="button" onClick={refresh}>{t('manage.retry')}</button>
        </div>
      )}
      {organizations.data && farms.data && (
        <OrganizationsSection
          organizations={organizations.data}
          farms={farms.data}
          onLocationsChanged={() => { refresh(); onLocationsChanged() }}
          onChanged={() => { refresh(); onOrganizationsChanged() }}
          onAccountsChanged={refresh}
        />
      )}
      {organizations.data && devices.data && farms.data && (
        <DevicesSection
          devices={devices.data}
          organizations={organizations.data}
          farms={farms.data}
          onZoneChanged={(deviceId, zoneId) => {
            // Shown at once, so the choice does not jump back while the list loads.
            queryClient.setQueryData<ManagedDevice[]>(['management', 'devices'], (current) =>
              current?.map((device) => (device.deviceId === deviceId ? { ...device, zoneId: zoneId ?? undefined } : device)))
            refresh()
            onLocationsChanged()
          }}
          onChanged={refresh}
          onMoved={() => { refresh(); onDeviceMoved() }}
        />
      )}
    </div>
  )
}
