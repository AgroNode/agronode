import { useI18n } from '../i18n'
import type { OrganizationSummary } from '../types/organization'

type Props = {
  organizations: OrganizationSummary[]
  value: number | null
  onChange: (organizationId: number | null) => void
}

export function OrganizationSelect({ organizations, value, onChange }: Props) {
  const { t } = useI18n()
  return (
    <select
      className="control"
      aria-label={t('dash.organization')}
      value={value ?? ''}
      onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))}
    >
      <option value="">{t('dash.allOrganizations')}</option>
      {organizations.map((organization) => (
        <option key={organization.id} value={organization.id}>{organization.name}</option>
      ))}
    </select>
  )
}
