import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Area, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from 'recharts'

import { formatNumber, formatSensorOption, getSensorUnit, withUnit } from '../features/sensors/format'
import { limitState } from '../features/sensors/limits'
import { groupSamples } from '../features/telemetry/readings'
import { useI18n } from '../i18n'
import type { TelemetryAggregate, TelemetryReading, TriggerExecutionEvent, TriggerListItem } from '../types/telemetry'
import { detectGaps, keyTarget, nearestPoint, timeSpan, type ChartPoint } from './chartData'

type Props = {
  data: TelemetryReading[]
  statsData: TelemetryReading[]
  isHistory: boolean
  aggregate: TelemetryAggregate | null
  triggers: Record<string, TriggerListItem>
  triggerEvents: TriggerExecutionEvent[]
  /** Latest values; a sensor without one shows the last value of the period. */
  currentValues: Record<string, { value: number }>
  sensors: string[]
  isLoading: boolean
}

const DAY_MS = 24 * 60 * 60 * 1000
const MIN_ZOOM = 0.08
const HEIGHT = 132

function formatAxisTime(time: number, spanMs: number, locale: string): string {
  const date = new Date(time)
  const clock = { hour: '2-digit', minute: '2-digit' } as const
  const day = { day: '2-digit', month: '2-digit' } as const
  if (spanMs <= DAY_MS) return date.toLocaleTimeString(locale, clock)
  if (spanMs <= 7 * DAY_MS) return date.toLocaleString(locale, { ...day, ...clock })
  if (spanMs <= 400 * DAY_MS) return date.toLocaleDateString(locale, day)
  return date.toLocaleDateString(locale, { month: '2-digit', year: 'numeric' })
}

function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60000)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} h ${minutes % 60} min`
  return `${Math.round(hours / 24)} d`
}

function computeStats(values: number[]): { min: number; max: number; avg: number } | null {
  if (values.length === 0) return null
  let min = values[0], max = values[0], sum = 0
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
    sum += value
  }
  return { min, max, avg: sum / values.length }
}

function useSeries({ data, statsData, isHistory, aggregate, sensors }: Props) {
  return useMemo(() => {
    const samples = groupSamples(data)
    const statSamples = groupSamples(statsData)
    return sensors.map((sensorId) => {
      const averages: ChartPoint[] = (aggregate?.buckets ?? []).flatMap((bucket) => {
        const stat = bucket.sensors[sensorId]
        return stat ? [{ time: new Date(bucket.time).getTime(), value: stat.avg, range: [stat.min, stat.max] as [number, number] }] : []
      })
      const useAverages = isHistory && averages.length > 0
      const summary = useAverages ? aggregate?.summary[sensorId] : undefined
      return {
        sensorId,
        ...detectGaps(useAverages ? averages : (samples[sensorId] ?? [])),
        stats: summary ?? computeStats((statSamples[sensorId] ?? []).map((sample) => sample.value)),
        lastValue: statSamples[sensorId]?.at(-1)?.value,
      }
    })
  }, [data, statsData, isHistory, aggregate, sensors])
}

export function TelemetryLineChart(props: Props) {
  const { isHistory, triggers, triggerEvents, currentValues, sensors, isLoading } = props
  const { t, locale } = useI18n()
  const [zoom, setZoom] = useState<[number, number]>([0, 1])
  /** Time under the cursor, moved by the pointer or the keyboard. */
  const [inspected, setInspected] = useState<number | null>(null)
  const series = useSeries(props)

  const span = timeSpan(series.map(({ points }) => points))
  if (!span) {
    return <p role="status" className="empty">{isLoading ? t('overview.loading') : t('chart.noData')}</p>
  }

  const [start, end] = span
  const from = start + (end - start) * zoom[0]
  const to = start + (end - start) * zoom[1]
  const isZoomed = zoom[0] > 0 || zoom[1] < 1
  const hoverTime = inspected !== null && inspected >= from && inspected <= to ? inspected : null
  const hover = hoverTime === null ? null : (hoverTime - from) / (to - from)

  const handleMove = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    setInspected(from + (to - from) * Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)))
  }

  const describe = (point: ChartPoint | null | undefined, time: number, sensorId: string) => ({
    time: new Date(point?.time ?? time).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }),
    value: point?.value == null ? t('device.offline') : withUnit(point.value, sensorId),
  })

  return (
    <div className="charts">
      {series.map(({ sensorId, points, gaps, stats, lastValue }) => {
        const trigger = triggers[sensorId]
        const value = currentValues[sensorId]?.value ?? lastValue
        const alarm = value !== undefined && limitState(value, trigger) !== 'ok'
        const point = hoverTime === null ? null : nearestPoint(points, gaps, hoverTime)
        const shown = hoverTime === null ? null : describe(point, hoverTime, sensorId)
        const measured = points.filter((item) => item.value !== null && item.time >= from && item.time <= to)
        const nearest = hoverTime === null ? null : nearestPoint(measured, [], hoverTime)
        const index = nearest ? measured.indexOf(nearest) : measured.length - 1
        const spoken = shown ?? (measured.length > 0 ? describe(measured[index], to, sensorId) : null)
        const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
          const next = keyTarget(event.key, index, measured.length)
          if (next === null) return
          event.preventDefault()
          setInspected(measured[next].time)
        }
        return (
          <section key={sensorId} className="chart">
            <div className="chart-summary">
              <h2>{formatSensorOption(sensorId, sensors)}</h2>
              <p className={alarm ? 'value value-alarm' : 'value'}>
                {value === undefined ? '–' : formatNumber(value)}<span className="unit">{getSensorUnit(sensorId)}</span>
              </p>
              <p className="chart-stats">
                {stats
                  ? t('chart.stats', { min: stats.min.toFixed(1), max: stats.max.toFixed(1), avg: stats.avg.toFixed(1) })
                  : t('chart.noData')}
              </p>
            </div>
            <div className="chart-plot">
              <Plot
                points={points}
                gaps={isHistory ? gaps : []}
                trigger={trigger}
                events={triggerEvents.filter((event) => event.sensorId === sensorId)}
                domain={[from, to]}
                stats={stats}
              />
              <div
                className="chart-hover"
                // A slider lets the keyboard and screen readers go through the readings.
                role="slider"
                tabIndex={0}
                aria-label={t('chart.aria', { sensor: formatSensorOption(sensorId, sensors) })}
                aria-valuemin={0}
                aria-valuemax={Math.max(0, measured.length - 1)}
                aria-valuenow={Math.max(0, index)}
                aria-valuetext={spoken ? `${spoken.time}, ${spoken.value}` : t('chart.noData')}
                onPointerMove={handleMove}
                onPointerDown={handleMove}
                onPointerLeave={() => setInspected(null)}
                onFocus={(event) => {
                  if (event.currentTarget.matches(':focus-visible') && measured.length > 0) setInspected(measured[measured.length - 1].time)
                }}
                onBlur={() => setInspected(null)}
                onKeyDown={handleKey}
              >
                {hover !== null && shown && (
                  <>
                    <span className="chart-cursor" style={{ left: `${hover * 100}%` }} />
                    <span className={hover > 0.6 ? 'chart-tip chart-tip-left' : 'chart-tip'} style={{ left: `${hover * 100}%` }}>
                      {shown.time}{'  '}{shown.value}
                    </span>
                  </>
                )}
              </div>
            </div>
          </section>
        )
      })}

      <div className="chart-axis">
        <span className="chart-legend">
          {sensors.some((id) => triggers[id]?.min !== undefined || triggers[id]?.max !== undefined) && t('chart.zone')}
        </span>
        <div className="chart-axis-body">
          <div className="chart-ticks">
            {[0, 0.25, 0.5, 0.75, 1].map((part) => (
              <span key={part}>{formatAxisTime(from + (to - from) * part, to - from, locale)}</span>
            ))}
          </div>
          <div className="zoom">
            <span className="zoom-track" />
            <span className="zoom-range" style={{ left: `${zoom[0] * 100}%`, width: `${(zoom[1] - zoom[0]) * 100}%` }} />
            <input
              type="range" min="0" max="1" step="0.01" value={zoom[0]} aria-label={t('chart.zoomStart')}
              onChange={(event) => setZoom([Math.min(Number(event.target.value), zoom[1] - MIN_ZOOM), zoom[1]])}
            />
            <input
              type="range" min="0" max="1" step="0.01" value={zoom[1]} aria-label={t('chart.zoomEnd')}
              onChange={(event) => setZoom([zoom[0], Math.max(Number(event.target.value), zoom[0] + MIN_ZOOM)])}
            />
          </div>
          <div className="zoom-hint">
            <span>{t('chart.zoomHint')}</span>
            {isZoomed && <button type="button" className="link" onClick={() => setZoom([0, 1])}>{t('chart.zoomReset')}</button>}
          </div>
        </div>
      </div>
    </div>
  )
}

type PlotProps = {
  points: ChartPoint[]
  gaps: { from: number; to: number }[]
  trigger: TriggerListItem | undefined
  events: TriggerExecutionEvent[]
  domain: [number, number]
  stats: { min: number; max: number } | null
}

function Plot({ points, gaps, trigger, events, domain, stats }: PlotProps) {
  const { t, locale } = useI18n()
  const gradientId = useId()
  const { min, max } = trigger ?? {}
  const known = [min, max, stats?.min, stats?.max].filter((value) => value !== undefined)
  const top = known.length ? Math.max(...known) : 1
  const bottom = known.length ? Math.min(...known) : 0
  const pad = (top - bottom) * 0.15 || Math.abs(top) * 0.1 || 1
  const [lo, hi] = [bottom - pad, top + pad]
  const offset = (value: number) => (hi - value) / (hi - lo)
  // Without limits the axis shows the extremes of the period instead.
  const hasLimits = min !== undefined || max !== undefined
  const marks = hasLimits ? [max, min] : [stats?.max, stats?.min]
  const visibleEvents = events
    .map((event) => ({ ...event, time: new Date(event.triggeredAt).getTime() }))
    .filter(({ time }) => time >= domain[0] && time <= domain[1])

  return (
    <>
      <div className="chart-marks" aria-hidden="true">
        {[...new Set(marks)].map((mark) => mark !== undefined && (
          <span key={mark} style={{ top: `${offset(mark) * 100}%` }}>{hasLimits ? mark : formatNumber(mark)}</span>
        ))}
      </div>
      <div className="chart-canvas" aria-hidden="true">
        <ResponsiveContainer width="100%" height={HEIGHT} initialDimension={{ width: 700, height: HEIGHT }}>
          <ComposedChart data={points} margin={{ top: 0, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
            <defs>
              {/* The line changes colour exactly where it crosses a limit. */}
              <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2={HEIGHT}>
                {max !== undefined && <><stop offset={0} className="stop-alarm" /><stop offset={offset(max)} className="stop-alarm" /></>}
                <stop offset={max === undefined ? 0 : offset(max)} className="stop-ok" />
                <stop offset={min === undefined ? 1 : offset(min)} className="stop-ok" />
                {min !== undefined && <><stop offset={offset(min)} className="stop-alarm" /><stop offset={1} className="stop-alarm" /></>}
              </linearGradient>
            </defs>
            <XAxis dataKey="time" type="number" scale="time" domain={domain} allowDataOverflow hide />
            <YAxis domain={[lo, hi]} allowDataOverflow hide />
            {(min !== undefined || max !== undefined) && (
              <ReferenceArea y1={min ?? lo} y2={max ?? hi} className="chart-band" stroke="none" />
            )}
            <Area type="linear" dataKey="range" stroke="none" className="chart-spread" isAnimationActive={false} activeDot={false} />
            <Line type="linear" dataKey="value" stroke={`url(#${gradientId})`} strokeWidth={2} dot={points.length === 1 ? { r: 4, fill: `url(#${gradientId})`, stroke: 'none' } : false} activeDot={false} isAnimationActive={false} />
            {gaps.filter((gap) => gap.to > domain[0] && gap.from < domain[1]).map((gap) => (
              <ReferenceArea
                key={gap.from}
                x1={Math.max(gap.from, domain[0])}
                x2={Math.min(gap.to, domain[1])}
                ifOverflow="hidden"
                className="chart-gap"
                stroke="none"
                label={{ value: t('chart.offline', { duration: formatDuration(gap.to - gap.from) }), className: 'chart-gap-label', position: 'center' }}
              />
            ))}
            {visibleEvents.map((event) => (
              <ReferenceLine
                key={`${event.ruleId}-${event.time}`}
                x={event.time}
                strokeWidth={2}
                className={`chart-event chart-event-${event.status}`}
                label={visibleEvents.length <= 6
                  ? { value: new Date(event.time).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }), className: 'chart-event-label', position: 'insideTopLeft' }
                  : undefined}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </>
  )
}
