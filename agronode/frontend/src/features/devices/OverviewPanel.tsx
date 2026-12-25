import type { ReactNode } from 'react'
import { useI18n } from '../../i18n'
import type { TriggerListItem } from '../../types/telemetry'
import { formatLimit, formatNumber, formatRange, formatSensorLabel, getSensorUnit, withUnit } from '../sensors/format'
import { hourTrend, limitState, sensorScale, type LimitState, type Sample } from '../sensors/limits'
import type { SensorSnapshot } from '../telemetry/readings'

type Props = {
  sensors: string[]
  snapshot: SensorSnapshot
  /** Readings of the last hour, ascending. */
  samples: Record<string, Sample[]>
  triggers: Record<string, TriggerListItem>
  isLoading: boolean
  /** Values are no longer live, so they are shown muted. */
  isStale: boolean
  onLimits: (sensorId: string) => void
  children: ReactNode
}

export function OverviewPanel({ sensors, snapshot, samples, triggers, isLoading, isStale, onLimits, children }: Props) {
  const { t } = useI18n()

  if (isLoading && Object.keys(snapshot).length === 0) {
    return (
      <>
        <p role="status">{t('overview.loading')}</p>
        <div aria-hidden="true">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="sensor-row skeleton"><span /><span /><span /><span /></div>
          ))}
        </div>
      </>
    )
  }

  return (
    <>
      <section aria-label={t('tab.sensors')} className={isStale ? 'sensor-rows stale' : 'sensor-rows'}>
        {sensors.map((sensorId) => (
          <SensorRow
            key={sensorId}
            sensorId={sensorId}
            value={snapshot[sensorId]?.value}
            samples={samples[sensorId] ?? []}
            trigger={triggers[sensorId]}
            onLimits={onLimits}
          />
        ))}
      </section>
      <div className="overview-details">{children}</div>
    </>
  )
}

type RowProps = {
  sensorId: string
  value: number | undefined
  samples: Sample[]
  trigger: TriggerListItem | undefined
  onLimits: (sensorId: string) => void
}

function SensorRow({ sensorId, value, samples, trigger, onLimits }: RowProps) {
  const { t } = useI18n()
  const label = formatSensorLabel(sensorId)
  const unit = getSensorUnit(sensorId)
  const { min, max } = trigger ?? {}
  const hasLimits = min !== undefined || max !== undefined
  const state: LimitState = value === undefined ? 'ok' : limitState(value, trigger)
  const range = formatRange(min, max, sensorId)
  const limitsText = !hasLimits
    ? t('limits.none')
    : state === 'above'
      ? t('limits.above', { max: formatLimit(max!, sensorId) })
      : state === 'below'
        ? t('limits.below', { min: formatLimit(min!, sensorId) })
        : t('limits.allowed', { range })

  return (
    <article className={state === 'ok' ? 'sensor-row' : 'sensor-row sensor-alarm'}>
      <div className="sensor-name">
        <h3>{label}</h3>
        <p className="sensor-id">{sensorId}</p>
      </div>
      <p className="sensor-value">
        {value === undefined ? '–' : formatNumber(value)}
        {unit && <span className="unit">{unit}</span>}
      </p>
      <div className="sensor-range">
        {hasLimits && value !== undefined && (
          <RangeBar value={value} min={min} max={max} unit={unit} label={`${label} ${withUnit(value, sensorId)}. ${limitsText}`} />
        )}
        <p className="sensor-id">{limitsText}</p>
      </div>
      <Sparkline samples={samples} unit={unit} />
      <button type="button" className="link" aria-label={t('limits.for', { sensor: label })} onClick={() => onLimits(sensorId)}>
        {hasLimits ? t('limits.link') : t('limits.add')}
      </button>
    </article>
  )
}

function RangeBar({ value, min, max, unit, label }: { value: number; min?: number; max?: number; unit: string; label: string }) {
  const [lo, hi] = sensorScale(unit, [value, min, max].filter((item) => item !== undefined))
  const percent = (item: number) => ((item - lo) / (hi - lo)) * 100
  const from = percent(min ?? lo)
  return (
    <div className="range-bar" role="img" aria-label={label}>
      <span className="range-track" />
      <span className="range-allowed" style={{ left: `${from}%`, width: `${percent(max ?? hi) - from}%` }} />
      <span className="range-marker" style={{ left: `${percent(value)}%` }} />
    </div>
  )
}

function Sparkline({ samples, unit }: { samples: Sample[]; unit: string }) {
  const last = samples.at(-1)
  if (!last || samples.length < 2) return <span className="sparkline" />
  const trend = hourTrend(samples, last.time)
  const values = trend.map((point) => point.value)
  const [lo, hi] = sensorScale(unit, values)
  const middle = (Math.min(...values) + Math.max(...values)) / 2
  // Small noise should look small: the graph never spans less than 5 % of the sensor's scale.
  const span = Math.max(Math.max(...values) - Math.min(...values), (hi - lo) * 0.05)
  const points = trend.map((point) =>
    `${(2 + (point.time / 19) * 116).toFixed(1)},${(18 - ((point.value - middle) / span) * 28).toFixed(1)}`)
  return (
    <svg className="sparkline" viewBox="0 0 120 36" aria-hidden="true"><polyline points={points.join(' ')} /></svg>
  )
}
