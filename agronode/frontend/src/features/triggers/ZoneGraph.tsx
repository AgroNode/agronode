import { useState, type PointerEvent } from 'react'
import type { MembershipFunction } from '../../entities/trigger/fuzzy'
import { formatNumber } from '../sensors/format'
import { dragParameter, labelRows, zoneColor, zoneDegree, zoneHandles } from './fuzzyModel'

/** A zone with its position in the whole configuration. */
export type IndexedZone = { zone: MembershipFunction; index: number }

type Props = {
  label: string
  unit: string
  zones: IndexedZone[]
  scale: [number, number]
  value: number | undefined
  onChange: (index: number, parameters: number[]) => void
}

type Drag = { index: number; parameter: number; scale: [number, number] }

const STEPS = 200
const HIT_RADIUS = 26
const LABEL_ROW = 20

export function ZoneGraph({ label, unit, zones, scale: currentScale, value, onChange }: Props) {
  const [drag, setDrag] = useState<Drag | null>(null)
  // The scale depends on the parameters, so it is kept still while one of them is dragged.
  const scale = drag?.scale ?? currentScale
  const [lo, hi] = scale
  const percent = (x: number) => ((x - lo) / (hi - lo)) * 100

  const handles = zones.flatMap(({ zone, index }, order) =>
    zoneHandles(zone)
      .filter((handle) => Number.isFinite(handle.x) && handle.x >= lo && handle.x <= hi)
      .map((handle) => ({ ...handle, index, order })))

  const curves = zones.map(({ zone, index }, order) => {
    const degrees = Array.from({ length: STEPS + 1 }, (_, i) => zoneDegree(zone, lo + ((hi - lo) * i) / STEPS))
    const line = degrees.map((degree, i) => `${i ? 'L' : 'M'}${i * 5} ${(200 - 200 * degree).toFixed(1)}`).join('')
    const peak = degrees.flatMap((degree, i) => (degree > 0.98 ? [i / STEPS] : []))
    const fallback = percent(zoneHandles(zone)[0].x) / 100
    const center = peak.length ? peak.reduce((sum, x) => sum + x, 0) / peak.length : Number.isFinite(fallback) ? fallback : 0
    return { name: zone.name, index, line, color: zoneColor(order), left: Math.max(5, Math.min(94, center * 100)) }
  })
  const rows = labelRows(curves)

  const position = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top, width: box.width, height: box.height }
  }

  const handleDown = (event: PointerEvent<HTMLDivElement>) => {
    const { x, y, width, height } = position(event)
    let nearest: (typeof handles)[number] | null = null
    let distance = HIT_RADIUS
    for (const handle of handles) {
      const current = Math.hypot((percent(handle.x) / 100) * width - x, (1 - handle.y) * height - y)
      if (current < distance) {
        nearest = handle
        distance = current
      }
    }
    if (!nearest) return
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ index: nearest.index, parameter: nearest.parameter, scale })
  }

  const handleMove = (event: PointerEvent<HTMLDivElement>) => {
    const zone = drag && zones.find((item) => item.index === drag.index)?.zone
    if (!zone) return
    const { x, width } = position(event)
    onChange(drag.index, dragParameter(zone, drag.parameter, lo + (x / width) * (hi - lo), scale))
  }

  return (
    <div className="zone-graph" style={{ paddingTop: 34 + LABEL_ROW * Math.max(0, ...rows) }}>
      <div
        className={drag ? 'zone-plot zone-dragging' : 'zone-plot'}
        role="img"
        aria-label={label}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
      >
        {curves.map(({ name, index, line, color, left }, order) => (
          <div key={index} style={{ color }}>
            <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
              <path d={`${line}L1000 200L0 200Z`} fill="currentColor" fillOpacity="0.1" />
              <path d={line} fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
            </svg>
            <span className="zone-label" style={{ left: `${left}%`, top: -26 - LABEL_ROW * rows[order] }}>{name}</span>
          </div>
        ))}
        {value !== undefined && value >= lo && value <= hi && <span className="zone-now" style={{ left: `${percent(value)}%` }} />}
        {handles.map((handle) => (
          <span
            key={`${handle.index}-${handle.parameter}`}
            className="zone-handle"
            style={{ left: `${percent(handle.x)}%`, top: `${(1 - handle.y) * 100}%`, borderColor: zoneColor(handle.order) }}
          />
        ))}
      </div>
      <div className="zone-ticks" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i}>{formatNumber(lo + ((hi - lo) * i) / 4)}{i === 4 && unit ? ` ${unit}` : ''}</span>
        ))}
      </div>
    </div>
  )
}
