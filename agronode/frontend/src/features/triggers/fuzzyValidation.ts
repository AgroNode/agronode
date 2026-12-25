// validation util for fuzzy triggers
import { translate } from '../../i18n'
import { formatSensorLabel } from '../sensors/format'
import { invalidParameters, isMembershipType, MEMBERSHIP_SPECS } from './membership'

export type ValidationResult = {
  errors: string[]
  invalidMfIndexes: number[]
  invalidMfParamIndexesMap: Record<number, number[]>
  invalidRuleConditionIndexes: Record<number, number[]>
  invalidRuleActionIndexes: number[]
  invalidRuleNameIndexes: number[]
  invalidRuleUrlIndexes: number[]
}

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'number')
}

function zoneKey(sensor: string, name: string): string {
  return JSON.stringify([sensor, name])
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim()) && URL.canParse(value.trim())
}

export function validateFuzzyConfig(cfg: unknown): ValidationResult {
  const errors: string[] = []
  const mfInvalid: number[] = []
  const mfParamInvalidMap: Record<number, number[]> = {}
  const ruleCondInvalid: Record<number, number[]> = {}
  const ruleActionInvalid: number[] = []
  const ruleNameInvalid: number[] = []
  const ruleUrlInvalid: number[] = []

  const result = {
    errors,
    invalidMfIndexes: mfInvalid,
    invalidMfParamIndexesMap: mfParamInvalidMap,
    invalidRuleNameIndexes: ruleNameInvalid,
    invalidRuleConditionIndexes: ruleCondInvalid,
    invalidRuleActionIndexes: ruleActionInvalid,
    invalidRuleUrlIndexes: ruleUrlInvalid,
  }
  if (!cfg) return result

  const config = isRecord(cfg) ? cfg : {}

  if (!Array.isArray(config.membershipFunctions)) {
    errors.push(translate('fuzzy.err.mfArray'))
  } else if (config.membershipFunctions.length === 0) {
    errors.push(translate('fuzzy.err.noMembership'))
  } else {
    const seen = new Set<string>()
    config.membershipFunctions.forEach((value, idx) => {
      const mf = isRecord(value) ? value : {}
      const sensor = typeof mf.sensor === 'string' ? mf.sensor : ''
      const sensorName = formatSensorLabel(sensor)
      if (typeof mf.name !== 'string' || !mf.name.trim()) {
        errors.push(translate('fuzzy.err.zoneName', { sensor: sensorName }))
        mfInvalid.push(idx)
        return
      }
      const zone = zoneKey(sensor, mf.name)
      if (seen.has(zone)) {
        errors.push(translate('fuzzy.err.zoneDuplicate', { sensor: sensorName, name: mf.name }))
        mfInvalid.push(idx)
      }
      seen.add(zone)
      if (!isMembershipType(mf.type)) {
        errors.push(translate('fuzzy.err.zoneType', { sensor: sensorName, name: mf.name }))
        mfInvalid.push(idx)
        return
      }
      const parameters = isNumberArray(mf.parameters) ? mf.parameters : []
      const bad = invalidParameters(mf.type, parameters)
      if (bad.length > 0 || parameters.length !== MEMBERSHIP_SPECS[mf.type].paramKeys.length) {
        const key = parameters.length === 0 || bad.some((i) => !Number.isFinite(parameters[i]))
          ? 'fuzzy.err.zoneNumbers'
          : mf.type === 'gaussian' || mf.type === 'bell'
            ? 'fuzzy.err.zonePositive'
            : mf.type === 'sigmoid' ? 'fuzzy.err.zoneSlope' : 'fuzzy.err.zoneOrder'
        errors.push(translate(key, { sensor: sensorName, name: mf.name }))
        mfParamInvalidMap[idx] = bad
      }
    })
  }

  if (!Array.isArray(config.rules)) {
    errors.push(translate('fuzzy.err.rulesArray'))
  } else {
    const zones = new Set(
      (Array.isArray(config.membershipFunctions) ? config.membershipFunctions : []).flatMap((value) =>
        isRecord(value) && typeof value.name === 'string'
          ? [zoneKey(typeof value.sensor === 'string' ? value.sensor : '', value.name)]
          : []),
    )
    config.rules.forEach((value, rIdx) => {
      const rule = isRecord(value) ? value : {}
      const unnamed = typeof rule.name !== 'string' || !rule.name.trim()
      const ruleName = unnamed ? translate('fuzzy.newRule', { n: rIdx + 1 }) : String(rule.name)
      if (unnamed) {
        errors.push(translate('fuzzy.err.ruleName', { n: rIdx + 1 }))
        ruleNameInvalid.push(rIdx)
      }
      if (!Array.isArray(rule.conditions) || rule.conditions.length === 0) {
        errors.push(translate('fuzzy.err.ruleNoCondition', { rule: ruleName }))
        ruleCondInvalid[rIdx] = []
        return
      }
      rule.conditions.forEach((value, cIdx) => {
        const condition = isRecord(value) ? value : {}
        const sensor = typeof condition.sensor === 'string' ? condition.sensor : ''
        const membership = typeof condition.membership === 'string' ? condition.membership : ''
        // A zone belongs to one sensor, so the pair has to exist, not just the name.
        if (membership && zones.has(zoneKey(sensor, membership))) return
        errors.push(translate('fuzzy.err.ruleZone', { rule: ruleName, sensor: formatSensorLabel(sensor) }))
        ;(ruleCondInvalid[rIdx] ??= []).push(cIdx)
      })
      const action = isRecord(rule.action) ? rule.action : null
      if (!action || typeof action.value !== 'number' || !Number.isFinite(action.value)) {
        errors.push(translate('fuzzy.err.ruleAction', { rule: ruleName }))
        ruleActionInvalid.push(rIdx)
      }

      if (action?.type === 'http' && !(typeof action.url === 'string' && isHttpUrl(action.url))) {
        errors.push(translate('fuzzy.err.httpUrl', { rule: ruleName }))
        ruleUrlInvalid.push(rIdx)
      }
    })
  }

  return result
}
