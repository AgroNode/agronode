import type { MembershipFunction } from '../../entities/trigger/fuzzy'
import type { TranslationKey } from '../../i18n'

export type MembershipType = MembershipFunction['type']

type MembershipSpec = {
  labelKey: TranslationKey
  paramKeys: TranslationKey[]
}

export const MEMBERSHIP_SPECS: Record<MembershipType, MembershipSpec> = {
  triangle: { labelKey: 'fuzzy.triangle', paramKeys: ['fuzzy.p.from', 'fuzzy.p.peak', 'fuzzy.p.to'] },
  trapezoid: { labelKey: 'fuzzy.trapezoid', paramKeys: ['fuzzy.p.from', 'fuzzy.p.fullFrom', 'fuzzy.p.fullTo', 'fuzzy.p.to'] },
  left_shoulder: { labelKey: 'fuzzy.leftShoulder', paramKeys: ['fuzzy.p.fullTo', 'fuzzy.p.zeroFrom'] },
  right_shoulder: { labelKey: 'fuzzy.rightShoulder', paramKeys: ['fuzzy.p.zeroTo', 'fuzzy.p.fullFrom'] },
  gaussian: { labelKey: 'fuzzy.gaussian', paramKeys: ['fuzzy.p.center', 'fuzzy.p.width'] },
  bell: { labelKey: 'fuzzy.bell', paramKeys: ['fuzzy.p.width', 'fuzzy.p.slope', 'fuzzy.p.center'] },
  sigmoid: { labelKey: 'fuzzy.sigmoid', paramKeys: ['fuzzy.p.center', 'fuzzy.p.slope'] },
}

export const MEMBERSHIP_TYPES = Object.keys(MEMBERSHIP_SPECS) as MembershipType[]

export function isMembershipType(value: unknown): value is MembershipType {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(MEMBERSHIP_SPECS, value)
}

/** Indexes of parameters that make the function invalid; empty when it is valid. */
export function invalidParameters(type: MembershipType, p: number[]): number[] {
  if (p.length !== MEMBERSHIP_SPECS[type].paramKeys.length) return p.map((_, i) => i)

  const missing = p.flatMap((value, i) => (Number.isFinite(value) ? [] : [i]))
  // Comparing with an empty field would also mark its valid neighbour.
  if (missing.length > 0) return missing

  const bad = new Set<number>()
  switch (type) {
    case 'triangle':
    case 'trapezoid':
      for (let i = 0; i < p.length - 1; i++) if (!(p[i] <= p[i + 1])) { bad.add(i); bad.add(i + 1) }
      break
    case 'left_shoulder':
    case 'right_shoulder':
      if (!(p[0] < p[1])) { bad.add(0); bad.add(1) }
      break
    case 'gaussian':
      if (!(p[1] > 0)) bad.add(1)
      break
    case 'bell':
      if (!(p[0] > 0)) bad.add(0)
      if (!(p[1] > 0)) bad.add(1)
      break
    case 'sigmoid':
      if (p[1] === 0) bad.add(1)
      break
  }

  return [...bad].sort((x, y) => x - y)
}

export function evalMembership(mf: MembershipFunction, x: number): number {
  const p = mf.parameters
  if (!isMembershipType(mf.type) || p.length < MEMBERSHIP_SPECS[mf.type].paramKeys.length) return 0

  switch (mf.type) {
    case 'triangle': {
      const [a, b, c] = p
      if (a === c) return x === a ? 1 : 0
      if (x <= a || x >= c) return 0
      if (x === b) return 1
      return x < b ? (x - a) / (b - a) : (c - x) / (c - b)
    }
    case 'trapezoid': {
      const [a, b, c, d] = p
      if (x <= a || x >= d) return 0
      if (x >= b && x <= c) return 1
      return x < b ? (x - a) / (b - a) : (d - x) / (d - c)
    }
    case 'left_shoulder': {
      const [a, b] = p
      if (x <= a) return 1
      if (x >= b) return 0
      return (b - x) / (b - a)
    }
    case 'right_shoulder': {
      const [a, b] = p
      if (x <= a) return 0
      if (x >= b) return 1
      return (x - a) / (b - a)
    }
    case 'gaussian': {
      const [mean, sigma] = p
      if (!(sigma > 0)) return 0
      const d = (x - mean) / sigma
      return Math.exp(-0.5 * d * d)
    }
    case 'bell': {
      const [width, slope, center] = p
      if (!(width > 0) || !(slope > 0)) return 0
      return 1 / (1 + Math.pow(Math.abs((x - center) / width), 2 * slope))
    }
    case 'sigmoid': {
      const [center, slope] = p
      return 1 / (1 + Math.exp(-slope * (x - center)))
    }
  }
}
