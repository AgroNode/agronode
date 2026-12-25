export type ChartPoint = { time: number; value: number | null; range?: [number, number] | null }
export type Gap = { from: number; to: number }

// A gap is a pause much longer than the typical sampling interval (device offline).
export function detectGaps(points: ChartPoint[]): { points: ChartPoint[]; gaps: Gap[] } {
  if (points.length < 3) return { points, gaps: [] }

  const deltas = points.slice(1).map((point, i) => point.time - points[i].time).sort((a, b) => a - b)
  const threshold = Math.max(deltas[Math.floor(deltas.length / 2)] * 2.5, 2 * 60 * 1000)
  const result: { points: ChartPoint[]; gaps: Gap[] } = { points: [], gaps: [] }
  points.forEach((point, i) => {
    if (i > 0 && point.time - points[i - 1].time > threshold) {
      result.gaps.push({ from: points[i - 1].time, to: point.time })
      result.points.push({ time: points[i - 1].time + 1, value: null, range: null })
    }
    result.points.push(point)
  })
  return result
}

/** Time span of all series, or null without data. A single moment is padded so that it can be drawn. */
export function timeSpan(series: ChartPoint[][]): [number, number] | null {
  let start = Infinity
  let end = -Infinity
  for (const points of series) {
    if (points.length === 0) continue
    start = Math.min(start, points[0].time)
    end = Math.max(end, points[points.length - 1].time)
  }
  if (start > end) return null
  return start === end ? [start - 2 * 60 * 1000, end + 2 * 60 * 1000] : [start, end]
}

const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10, Home: -Infinity, End: Infinity,
}

/** Index of the point that a key moves to, or null for keys that do not move. */
export function keyTarget(key: string, index: number, count: number): number | null {
  if (!Object.hasOwn(KEY_STEPS, key) || count === 0) return null
  return Math.max(0, Math.min(count - 1, index + KEY_STEPS[key]))
}

/** The measured point nearest to a time, or null when that time falls into a gap. */
export function nearestPoint(points: ChartPoint[], gaps: Gap[], time: number): ChartPoint | null {
  if (gaps.some((gap) => time > gap.from && time < gap.to)) return null
  let best: ChartPoint | null = null
  for (const point of points) {
    if (point.value === null) continue
    if (!best || Math.abs(point.time - time) < Math.abs(best.time - time)) best = point
  }
  return best
}
