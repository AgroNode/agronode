export type Limits = { min?: number; max?: number }
export type LimitState = 'above' | 'below' | 'ok'
export type Sample = { time: number; value: number }

const HOUR_MS = 60 * 60 * 1000

/** The backend treats a value equal to the limit as crossed, so this does too. */
export function limitState(value: number, limits: Limits | undefined): LimitState {
  if (limits?.max !== undefined && value >= limits.max) return 'above'
  if (limits?.min !== undefined && value <= limits.min) return 'below'
  return 'ok'
}

/**
 * When the current violation began, from samples in ascending order.
 * Undefined when it began before the first sample, so its real start is unknown.
 */
export function violationStart(samples: Sample[], limits: Limits): number | undefined {
  let start: number | undefined
  let side: LimitState | undefined
  for (let i = samples.length - 1; i >= 0; i--) {
    const state = limitState(samples[i].value, limits)
    // Jumping from one limit to the other starts a new violation.
    if (state === 'ok' || (side && state !== side)) return start
    side = state
    start = samples[i].time
  }
  return undefined
}

const UNIT_SCALES: Record<string, [number, number]> = {
  '%': [0, 100],
  '°C': [0, 50],
  ppm: [0, 2000],
  dBm: [-100, -30],
}

function niceStep(span: number): number {
  const power = 10 ** Math.floor(Math.log10(span / 4))
  return [1, 2, 5, 10].map((factor) => factor * power).find((step) => span / step <= 5) ?? power * 10
}

/** Ends of a sensor's scale: the usual range of its unit, widened to fit the given values. */
export function sensorScale(unit: string, values: number[]): [number, number] {
  const known = Object.hasOwn(UNIT_SCALES, unit) ? UNIT_SCALES[unit] : undefined
  const finite = values.filter(Number.isFinite)
  if (known && finite.every((value) => value >= known[0] && value <= known[1])) return known
  const all = [...finite, ...(known ?? [])]
  if (all.length === 0) return [0, 100]
  let lo = Math.min(...all)
  let hi = Math.max(...all)
  if (!known) {
    const pad = (hi - lo) * 0.25 || Math.abs(hi) * 0.5 || 1
    // Do not invent negative values for a sensor that never reported one.
    lo = lo >= 0 ? Math.max(0, lo - pad) : lo - pad
    hi += pad
  }
  const step = niceStep(hi - lo)
  const round = (value: number) => Number(value.toPrecision(12))
  return [round(Math.floor(lo / step) * step), round(Math.ceil(hi / step) * step)]
}

/** Averages of the last hour in equal intervals, skipping intervals without data. */
export function hourTrend(samples: Sample[], now: number, buckets = 20): Sample[] {
  const width = HOUR_MS / buckets
  const sums = new Map<number, { sum: number; count: number }>()
  for (const { time, value } of samples) {
    const index = Math.min(buckets - 1, Math.floor((time - (now - HOUR_MS)) / width))
    if (index < 0) continue
    const bucket = sums.get(index) ?? { sum: 0, count: 0 }
    bucket.sum += value
    bucket.count += 1
    sums.set(index, bucket)
  }
  return [...sums].sort(([a], [b]) => a - b).map(([index, { sum, count }]) => ({ time: index, value: sum / count }))
}
