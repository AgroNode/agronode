import { useState, type FormEvent } from 'react'
import { useI18n } from '../../i18n'

type Props = {
  /** The range already shown, if any. */
  startDate: string | undefined
  endDate: string | undefined
  onApply: (startDate: string, endDate: string) => void
  onReset: () => void
}

function localDay(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

function yesterday(): Date {
  const date = new Date()
  date.setDate(date.getDate() - 1)
  return date
}

export function DateFilter({ startDate, endDate, onApply, onReset }: Props) {
  const { t } = useI18n()
  const [from, setFrom] = useState(() => localDay(startDate ? new Date(startDate) : yesterday()))
  const [to, setTo] = useState(() => localDay(endDate ? new Date(endDate) : new Date()))
  const [error, setError] = useState('')

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!from || !to) return setError(t('period.err.both'))
    if (from > to) return setError(t('period.err.order'))
    setError('')
    // Both ends are whole days in the viewer's time zone.
    onApply(new Date(`${from}T00:00:00`).toISOString(), new Date(`${to}T23:59:59`).toISOString())
  }

  return (
    <form className="date-filter" onSubmit={handleSubmit}>
      <label className="field">
        {t('common.from')}
        <input className="control" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
      </label>
      <label className="field">
        {t('common.to')}
        <input className="control" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </label>
      <button type="submit" className="button button-primary">{t('common.show')}</button>
      <button type="button" className="button" onClick={onReset}>{t('common.reset')}</button>
      <span role="status" className="error-text">{error}</span>
    </form>
  )
}
