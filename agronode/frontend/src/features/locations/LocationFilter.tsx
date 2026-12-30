import { useI18n } from '../../i18n'
import type { Farm } from '../../types/location'
import { locationOptions, type LocationFilterValue } from './locations'

type Props = { farms: Farm[]; value: LocationFilterValue; onChange: (value: LocationFilterValue) => void }

export function LocationFilter({ farms, value, onChange }: Props) {
  const { t } = useI18n()
  return (
    <select className="control" aria-label={t('location.filter')} value={value} onChange={(event) => onChange(event.target.value as LocationFilterValue)}>
      <option value="">{t('location.all')}</option>
      {locationOptions(farms).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      <option value="none">{t('location.none')}</option>
    </select>
  )
}
