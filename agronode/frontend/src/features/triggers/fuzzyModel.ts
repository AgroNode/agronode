import type { Action, FuzzyTrigger, MembershipFunction, Rule } from '../../entities/trigger/fuzzy'
import { evalMembership, invalidParameters, isMembershipType, MEMBERSHIP_SPECS, type MembershipType } from './membership'

/** Older configurations leave the sensor empty; the backend reads that as the trigger's own sensor. */
export function normalizeFuzzyConfig(config: FuzzyTrigger, sensorId: string): FuzzyTrigger {
  return {
    ...config,
    membershipFunctions: (config.membershipFunctions ?? []).map((zone) => ({ ...zone, sensor: zone.sensor || sensorId })),
    rules: (config.rules ?? []).map((rule) => ({
      ...rule,
      operator: rule.operator ?? 'AND',
      conditions: (rule.conditions ?? []).map((condition) => ({ ...condition, sensor: condition.sensor || sensorId })),
    })),
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isZone(value: unknown): value is MembershipFunction {
  return isObject(value) && typeof value.name === 'string' && isMembershipType(value.type) &&
    (value.sensor === undefined || typeof value.sensor === 'string') &&
    Array.isArray(value.parameters) && value.parameters.every((p) => typeof p === 'number') &&
    value.parameters.length === MEMBERSHIP_SPECS[value.type].paramKeys.length
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

/** The backend rejects the whole trigger when one of these has another type. */
function isAction(value: unknown): value is Action {
  return isObject(value) && typeof value.type === 'string' && typeof value.value === 'number' &&
    isOptionalString(value.url) && isOptionalString(value.method) && isOptionalString(value.body) &&
    (value.headers === undefined || (isObject(value.headers) && Object.values(value.headers).every((header) => typeof header === 'string')))
}

function isRule(value: unknown): value is Rule {
  return isObject(value) && typeof value.name === 'string' &&
    (value.operator === undefined || value.operator === 'AND' || value.operator === 'OR') &&
    Array.isArray(value.conditions) && value.conditions.every((c) =>
      isObject(c) && typeof c.membership === 'string' && (c.sensor === undefined || typeof c.sensor === 'string')) &&
    isAction(value.action)
}

/** The configuration in the text, or null while it is not one the editor can show. */
export function parseFuzzyConfig(text: string, sensorId: string): FuzzyTrigger | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(value) || !Array.isArray(value.membershipFunctions) || !Array.isArray(value.rules)) return null
  if (!isOptionalString(value.name)) return null
  if (!value.membershipFunctions.every(isZone) || !value.rules.every(isRule)) return null
  return normalizeFuzzyConfig(value as unknown as FuzzyTrigger, sensorId)
}

export function zoneDegree(zone: MembershipFunction, value: number | undefined): number {
  if (value === undefined || invalidParameters(zone.type, zone.parameters).length > 0) return 0
  const degree = evalMembership(zone, value)
  return Number.isNaN(degree) ? 0 : Math.max(0, Math.min(1, degree))
}

/** Same calculation as backend/internal/fuzzy/engine.go: the lowest degree for AND, the highest for OR. */
export function ruleStrength(rule: Rule, zones: MembershipFunction[], inputs: Record<string, number>): number {
  if (rule.conditions.length === 0) return 0
  const degrees = rule.conditions.map((condition) => {
    const zone = zones.find((item) => item.sensor === condition.sensor && item.name === condition.membership)
    return zone ? zoneDegree(zone, inputs[condition.sensor]) : 0
  })
  return rule.operator === 'OR' ? Math.max(...degrees) : Math.min(...degrees)
}

function round(value: number): number {
  return Number(value.toPrecision(10))
}

export function scaleStep(lo: number, hi: number): number {
  return 10 ** Math.floor(Math.log10((hi - lo) / 200) + 1e-9)
}

export function defaultParameters(type: MembershipType, lo: number, hi: number): number[] {
  const center = (lo + hi) / 2
  const unit = (hi - lo) * 0.1
  const parameters: Record<MembershipType, number[]> = {
    triangle: [center - 2 * unit, center, center + 2 * unit],
    trapezoid: [center - 2 * unit, center - unit, center + unit, center + 2 * unit],
    left_shoulder: [center - unit, center + unit],
    right_shoulder: [center - unit, center + unit],
    gaussian: [center, unit],
    bell: [unit, 2, center],
    sigmoid: [center, 2 / unit],
  }
  return parameters[type].map(round)
}

export type Handle = { parameter: number; x: number; y: number }

/** Points on the graph that can be dragged to change a parameter. */
export function zoneHandles({ type, parameters: p }: MembershipFunction): Handle[] {
  switch (type) {
    case 'triangle': return [{ parameter: 0, x: p[0], y: 0 }, { parameter: 1, x: p[1], y: 1 }, { parameter: 2, x: p[2], y: 0 }]
    case 'trapezoid': return p.map((x, parameter) => ({ parameter, x, y: parameter === 1 || parameter === 2 ? 1 : 0 }))
    case 'left_shoulder': return [{ parameter: 0, x: p[0], y: 1 }, { parameter: 1, x: p[1], y: 0 }]
    case 'right_shoulder': return [{ parameter: 0, x: p[0], y: 0 }, { parameter: 1, x: p[1], y: 1 }]
    case 'gaussian': return [{ parameter: 0, x: p[0], y: 1 }, { parameter: 1, x: p[0] + p[1], y: Math.exp(-0.5) }]
    case 'bell': return [{ parameter: 2, x: p[2], y: 1 }, { parameter: 0, x: p[2] + p[0], y: 0.5 }]
    case 'sigmoid': return [{ parameter: 0, x: p[0], y: 0.5 }]
  }
}

/** Parameters after dragging one handle to x, kept in order and inside the scale. */
export function dragParameter(zone: MembershipFunction, parameter: number, x: number, [lo, hi]: [number, number]): number[] {
  const step = scaleStep(lo, hi)
  const next = [...zone.parameters]
  const snapped = Math.round(Math.max(lo, Math.min(hi, x)) / step) * step
  if (zone.type === 'gaussian' && parameter === 1) {
    next[1] = Math.max(step, Math.abs(snapped - next[0]))
  } else if (zone.type === 'bell' && parameter === 0) {
    next[0] = Math.max(step, Math.abs(snapped - next[2]))
  } else if (zone.type === 'gaussian' || zone.type === 'bell' || zone.type === 'sigmoid') {
    next[parameter] = snapped
  } else {
    const from = parameter > 0 ? next[parameter - 1] + step : lo
    const to = parameter < next.length - 1 ? next[parameter + 1] - step : hi
    // The neighbours are closer than one step, so there is nowhere to move.
    if (from > to) return next
    next[parameter] = Math.max(from, Math.min(to, snapped))
  }
  next[parameter] = round(next[parameter])
  return next
}

export function zoneColor(index: number): string {
  return `var(--zone-${(index % 6) + 1})`
}

/** Row of each zone name above the graph, so that names of nearby zones do not overlap. */
export function labelRows(labels: { name: string; left: number }[]): number[] {
  // Percent of the narrowest graph, about 290 px, at 8 px per character plus a gap. Names are cut at 45%.
  const halfWidth = (name: string) => Math.min(45, name.length * 2.75) / 2 + 1
  const rows: number[] = []
  labels.forEach((label, i) => {
    let row = 0
    while (labels.slice(0, i).some((other, j) =>
      rows[j] === row && Math.abs(other.left - label.left) < halfWidth(other.name) + halfWidth(label.name))) row += 1
    rows.push(row)
  })
  return rows
}
