import type { ReactNode } from 'react'
import type { Action, Condition, MembershipFunction, Rule } from '../../entities/trigger/fuzzy'
import { useI18n } from '../../i18n'
import { NumberField } from './NumberField'

type Props = {
  rule: Rule
  zones: MembershipFunction[]
  sensorOptions: ReactNode
  defaultSensor: string
  targetDeviceId: string
  strength: number
  nameInvalid: boolean
  valueInvalid: boolean
  urlInvalid: boolean
  invalidConditions: number[]
  onChange: (change: Partial<Rule>) => void
  onActionChange: (change: Partial<Action>) => void
  onRemove: () => void
}

export function FuzzyRuleCard({
  rule, zones, sensorOptions, defaultSensor, targetDeviceId, strength, nameInvalid, valueInvalid, urlInvalid,
  invalidConditions, onChange, onActionChange, onRemove,
}: Props) {
  const { t } = useI18n()
  const { conditions, action } = rule
  const setCondition = (index: number, condition: Condition) =>
    onChange({ conditions: conditions.map((item, i) => (i === index ? condition : item)) })

  return (
    <article className="fuzzy-rule">
      <div className="fuzzy-rule-line">
        <input className="control fuzzy-rule-name" aria-label={t('fuzzy.ruleName')} value={rule.name} aria-invalid={nameInvalid} onChange={(event) => onChange({ name: event.target.value })} />
        <span className={strength > 0 ? 'state-alarm' : 'muted'}>{t('fuzzy.strength', { value: strength.toFixed(2) })}</span>
        <button type="button" className="link link-danger" aria-label={`${t('fuzzy.removeRule')}, ${rule.name}`} onClick={onRemove}>{t('fuzzy.removeRule')}</button>
      </div>

      {conditions.map((condition, index) => {
        const options = zones.filter((zone) => zone.sensor === condition.sensor && zone.name).map((zone) => zone.name)
        return (
          <div key={index} className="fuzzy-rule-line">
            {index === 0 ? <span className="fuzzy-word">{t('fuzzy.if')}</span> : (
              <select className="control fuzzy-word" aria-label={t('fuzzy.operator')} value={rule.operator ?? 'AND'} onChange={(event) => onChange({ operator: event.target.value as 'AND' | 'OR' })}>
                <option value="AND">{t('fuzzy.and')}</option>
                <option value="OR">{t('fuzzy.or')}</option>
              </select>
            )}
            <select className="control" aria-label={t('trigger.sensor')} value={condition.sensor} onChange={(event) => setCondition(index, { sensor: event.target.value, membership: '' })}>
              {sensorOptions}
            </select>
            <select className="control" aria-label={t('fuzzy.zone')} aria-invalid={invalidConditions.includes(index)} value={options.includes(condition.membership) ? condition.membership : ''} onChange={(event) => setCondition(index, { ...condition, membership: event.target.value })}>
              <option value="">{t('fuzzy.pickZone')}</option>
              {[...new Set(options)].map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            {conditions.length > 1 && (
              <button type="button" className="link link-danger" aria-label={t('fuzzy.removeCondition')} onClick={() => onChange({ conditions: conditions.filter((_, i) => i !== index) })}>
                {t('common.remove')}
              </button>
            )}
          </div>
        )
      })}
      <button type="button" className="link fuzzy-indent" onClick={() => onChange({ conditions: [...conditions, { sensor: defaultSensor, membership: '' }] })}>
        {t('fuzzy.addCondition')}
      </button>

      <div className="fuzzy-rule-line">
        <span className="fuzzy-word">{t('fuzzy.then')}</span>
        <select
          className="control"
          aria-label={t('fuzzy.action')}
          value={action.type}
          onChange={(event) => onActionChange(event.target.value === 'http'
            ? { type: 'http', method: action.method ?? 'POST', url: action.url ?? '' }
            : { type: event.target.value })}
        >
          <option value="activate">{t('fuzzy.actionActivate', { target: targetDeviceId })}</option>
          <option value="set">{t('fuzzy.actionSet', { target: targetDeviceId })}</option>
          <option value="http">{t('fuzzy.actionHttp')}</option>
          {!['activate', 'set', 'http'].includes(action.type) && <option value={action.type}>{action.type}</option>}
        </select>
        <label className="fuzzy-value">
          {t('fuzzy.value')}
          <NumberField value={action.value} invalid={valueInvalid} onChange={(value) => onActionChange({ value })} />
        </label>
      </div>

      {action.type === 'http' && (
        <div className="fuzzy-indent stack-small">
          <div className="fuzzy-rule-line">
            <select className="control fuzzy-method" aria-label={t('fuzzy.method')} value={action.method ?? 'POST'} onChange={(event) => onActionChange({ method: event.target.value })}>
              {['POST', 'GET', 'PUT', 'PATCH'].map((method) => <option key={method}>{method}</option>)}
            </select>
            <input className="control" type="url" aria-label="URL" placeholder="https://" value={action.url ?? ''} aria-invalid={urlInvalid} onChange={(event) => onActionChange({ url: event.target.value })} />
          </div>
          <label className="field">
            {t('fuzzy.webhookBody')}
            <textarea className="control" rows={3} value={action.body ?? ''} onChange={(event) => onActionChange({ body: event.target.value })} />
          </label>
        </div>
      )}
    </article>
  )
}
