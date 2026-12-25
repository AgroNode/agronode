import { useI18n } from '../../i18n'
import type { DateFilterPeriod } from './api'

export type PeriodChoice = 'live' | Exclude<DateFilterPeriod, ''>

const CHOICES = ['live', 'hour', 'day', 'week', 'month', 'year', 'custom'] as const

type Props = {
  value: PeriodChoice
  onChange: (choice: PeriodChoice) => void
}

export function DataModeSelector({ value, onChange }: Props) {
  const { t } = useI18n()
  const label = (choice: PeriodChoice) => t(choice === 'live' ? 'mode.live' : `period.${choice}`)
  return (
    <>
      <div role="group" aria-label={t('period.label')} className="segments">
        {CHOICES.map((choice) => (
          <button key={choice} type="button" aria-pressed={value === choice} onClick={() => onChange(choice)}>
            {label(choice)}
          </button>
        ))}
      </div>
      <label className="period-select">
        {t('period.label')}
        <select className="control" value={value} onChange={(event) => onChange(event.target.value as PeriodChoice)}>
          {CHOICES.map((choice) => <option key={choice} value={choice}>{label(choice)}</option>)}
        </select>
      </label>
    </>
  )
}
