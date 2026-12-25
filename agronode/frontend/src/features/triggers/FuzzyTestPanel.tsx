import type { MembershipFunction, Rule } from '../../entities/trigger/fuzzy'
import { useI18n } from '../../i18n'
import { formatNumber, formatSensorOption, getSensorUnit } from '../sensors/format'
import { DegreeBar } from './DegreeBar'
import { scaleStep, zoneDegree } from './fuzzyModel'

type Props = {
  sensors: string[]
  zones: MembershipFunction[]
  rules: Rule[]
  strengths: number[]
  inputs: Record<string, number>
  targetDeviceId: string
  scaleOf: (sensorId: string) => [number, number]
  onInput: (sensorId: string, value: number) => void
  onReset: () => void
}

export function FuzzyTestPanel({ sensors, zones, rules, strengths, inputs, targetDeviceId, scaleOf, onInput, onReset }: Props) {
  const { t } = useI18n()
  return (
    <aside className="fuzzy-test" aria-label={t('fuzzy.test')}>
      <div>
        <h2>{t('fuzzy.test')}</h2>
        <p className="muted">{t('fuzzy.testHint')}</p>
      </div>
      {sensors.map((sensorId) => {
        const [lo, hi] = scaleOf(sensorId)
        const value = inputs[sensorId]
        const label = formatSensorOption(sensorId, sensors)
        return (
          <div key={sensorId} className="stack-small">
            <label className="fuzzy-test-value" htmlFor={`test-${sensorId}`}>
              <span>{label}</span>
              <span className="value state-alarm">
                {value === undefined ? '–' : formatNumber(value)}<span className="unit">{getSensorUnit(sensorId)}</span>
              </span>
            </label>
            <input id={`test-${sensorId}`} type="range" min={lo} max={hi} step={scaleStep(lo, hi)} value={value ?? lo} onChange={(event) => onInput(sensorId, Number(event.target.value))} />
            {zones.filter((zone) => zone.sensor === sensorId).map((zone, index) => (
              <DegreeBar key={index} name={zone.name} degree={zoneDegree(zone, value)} colorIndex={index} />
            ))}
          </div>
        )
      })}
      <button type="button" className="button" onClick={onReset}>{t('fuzzy.resetTest')}</button>
      <div role="status" className="fuzzy-result">
        <h3>{t('fuzzy.result')}</h3>
        {rules.length === 0 && <p className="muted">{t('fuzzy.sendsNothing')}</p>}
        {rules.map((rule, index) => {
          const strength = strengths[index]
          const value = Number.isFinite(rule.action.value) ? (rule.action.value * strength).toFixed(2) : '–'
          return (
            <p key={index}>
              <strong>{rule.name}</strong><br />
              <span className={strength > 0 ? 'state-alarm' : 'muted'}>
                {strength > 0
                  ? t(rule.action.type === 'http' ? 'fuzzy.sendsHttp' : 'fuzzy.sends', { target: targetDeviceId, value })
                  : t('fuzzy.sendsNothing')}
              </span>
            </p>
          )
        })}
      </div>
    </aside>
  )
}
