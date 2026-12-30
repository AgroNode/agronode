import { useMemo, useState } from 'react'
import type { Action, FuzzyTrigger, MembershipFunction, Rule } from '../../entities/trigger/fuzzy'
import { useI18n } from '../../i18n'
import { formatSensorLabel, formatSensorOption, getSensorUnit } from '../sensors/format'
import { sensorScale } from '../sensors/limits'
import { FuzzyRuleCard } from './FuzzyRuleCard'
import { FuzzyTestPanel } from './FuzzyTestPanel'
import { defaultParameters, normalizeFuzzyConfig, parseFuzzyConfig, ruleStrength, zoneColor } from './fuzzyModel'
import { validateFuzzyConfig } from './fuzzyValidation'
import { MEMBERSHIP_SPECS, MEMBERSHIP_TYPES, type MembershipType } from './membership'
import { NumberField } from './NumberField'
import { useFuzzyConfig } from './useFuzzyConfig'
import { ZoneGraph } from './ZoneGraph'

type Props = {
  deviceId: string
  sensorId: string
  sensors: string[]
  currentValues: Record<string, number>
  /** Receives the commands when the sensor has no saved rule yet. */
  newRuleTarget: string
  onSave: (config: FuzzyTrigger) => Promise<void>
  onBack: () => void
}

export function FuzzyTriggerEditor(props: Props) {
  const { t } = useI18n()
  const loaded = useFuzzyConfig(props.deviceId, props.sensorId, props.newRuleTarget)

  if (loaded.status !== 'ready') {
    return (
      <>
        <button type="button" className="link back-link" onClick={props.onBack}>{t('fuzzy.back')}</button>
        <h1>{t('fuzzy.title', { sensor: formatSensorLabel(props.sensorId) })}</h1>
        {loaded.status === 'loading'
          ? <p role="status">{t('trigger.loading')}</p>
          : <p role="alert" className="error-text">{t('trigger.err.loadValues')}</p>}
      </>
    )
  }
  return (
    <LoadedEditor
      {...props}
      initialConfig={loaded.config}
      targetDeviceId={loaded.targetDeviceId}
    />
  )
}

type LoadedProps = Props & { initialConfig: FuzzyTrigger | null; targetDeviceId: string }
type SaveStatus = 'idle' | 'changed' | 'saved' | 'failed'

function LoadedEditor({
  deviceId, sensorId, sensors, currentValues, initialConfig, targetDeviceId, onSave, onBack,
}: LoadedProps) {
  const { t } = useI18n()
  const [config, setConfig] = useState<FuzzyTrigger>(() =>
    normalizeFuzzyConfig(initialConfig ?? { name: sensorId, membershipFunctions: [], rules: [] }, sensorId))
  const [status, setStatus] = useState<SaveStatus>('idle')
  // Separate from the status, which changes when the rules are edited during a save.
  const [isSaving, setIsSaving] = useState(false)
  const [selectedSensor, setSelectedSensor] = useState(sensorId)
  const [inputs, setInputs] = useState(currentValues)
  const [jsonOpen, setJsonOpen] = useState(false)
  const [jsonDraft, setJsonDraft] = useState<string | null>(null)

  const { membershipFunctions: zones, rules } = config
  const validation = useMemo(() => validateFuzzyConfig(config), [config])
  const allSensors = [...new Set([sensorId, ...sensors, ...zones.map((zone) => zone.sensor!), ...rules.flatMap((rule) => rule.conditions.map((c) => c.sensor))])]
  const testedSensors = allSensors.filter((id) => id === selectedSensor || zones.some((zone) => zone.sensor === id))
  const isInvalid = validation.errors.length > 0
  // Such a draft is not in the config yet, so saving would silently ignore it.
  const isDraftInvalid = jsonDraft !== null && !parseFuzzyConfig(jsonDraft, sensorId)

  const update = (next: FuzzyTrigger) => {
    setConfig(next)
    setStatus('changed')
    setJsonDraft(null)
  }
  const updateZone = (index: number, change: Partial<MembershipFunction>) =>
    update({ ...config, membershipFunctions: zones.map((zone, i) => (i === index ? { ...zone, ...change } : zone)) })
  const updateRule = (index: number, change: Partial<Rule>) =>
    update({ ...config, rules: rules.map((rule, i) => (i === index ? { ...rule, ...change } : rule)) })

  const scaleOf = (id: string): [number, number] => {
    const reach = zones.filter((zone) => zone.sensor === id).flatMap(({ type, parameters: p }) => {
      if (type === 'gaussian') return [p[0] - 2 * p[1], p[0] + 2 * p[1]]
      if (type === 'bell') return [p[2] - 2 * p[0], p[2] + 2 * p[0]]
      if (type === 'sigmoid') return [p[0]]
      return p
    })
    return sensorScale(getSensorUnit(id), [...reach, currentValues[id] ?? NaN])
  }

  const renameZone = (index: number, name: string) => {
    const zone = zones[index]
    // Rules refer to a zone by name, so they follow the rename. A second zone with the same name keeps them.
    const isUnique = !zones.some((other, i) => i !== index && other.sensor === zone.sensor && other.name === zone.name)
    update({
      ...config,
      membershipFunctions: zones.map((item, i) => (i === index ? { ...item, name } : item)),
      rules: !isUnique || !zone.name ? rules : rules.map((rule) => ({
        ...rule,
        conditions: rule.conditions.map((condition) =>
          condition.sensor === zone.sensor && condition.membership === zone.name ? { ...condition, membership: name } : condition),
      })),
    })
  }

  const addZone = () => {
    const taken = new Set(zones.filter((zone) => zone.sensor === selectedSensor).map((zone) => zone.name))
    let n = 1
    while (taken.has(t('fuzzy.newZone', { n }))) n++
    const [lo, hi] = scaleOf(selectedSensor)
    update({
      ...config,
      membershipFunctions: [...zones, {
        name: t('fuzzy.newZone', { n }), sensor: selectedSensor, type: 'triangle', parameters: defaultParameters('triangle', lo, hi),
      }],
    })
  }

  const addRule = () => update({
    ...config,
    rules: [...rules, {
      name: t('fuzzy.newRule', { n: rules.length + 1 }),
      operator: 'AND',
      conditions: [{ sensor: selectedSensor, membership: '' }],
      action: { type: 'activate', value: 1 },
    }],
  })

  const save = async () => {
    setIsSaving(true)
    setStatus('idle')
    try {
      await onSave(config)
      // Edits made while the request was running are still unsaved.
      setStatus((current) => (current === 'idle' ? 'saved' : current))
    } catch {
      setStatus('failed')
    } finally {
      setIsSaving(false)
    }
  }

  const sensorZones = zones.map((zone, index) => ({ zone, index })).filter(({ zone }) => zone.sensor === selectedSensor)
  const strengths = rules.map((rule) => ruleStrength(rule, zones, inputs))
  const statusText: Record<SaveStatus, string> = {
    idle: '', changed: t('fuzzy.unsaved'), saved: t('fuzzy.saved'), failed: t('trigger.err.save'),
  }
  const shownStatus = isDraftInvalid ? 'changed' : status
  const sensorOptions = allSensors.map((id) => <option key={id} value={id}>{formatSensorOption(id, allSensors)}</option>)

  return (
    <>
      <header className="page-header">
        <div>
          <button type="button" className="link back-link" onClick={onBack}>{t('fuzzy.back')}</button>
          <h1>{t('fuzzy.title', { sensor: formatSensorLabel(sensorId) })}</h1>
          <p className="muted">{t('fuzzy.subtitle', { device: deviceId, target: targetDeviceId })}</p>
        </div>
        <div className="rule-actions">
          <span role="status" className={shownStatus === 'saved' ? 'state-ok' : shownStatus === 'failed' ? 'error-text' : 'muted'}>{statusText[shownStatus]}</span>
          <button type="button" className="button button-primary" disabled={isInvalid || isDraftInvalid || isSaving} onClick={() => { void save() }}>
            {isSaving ? t('common.saving') : t('fuzzy.save')}
          </button>
        </div>
      </header>

      {isInvalid && (status !== 'idle' || initialConfig !== null) && (
        <section role="alert" className="notice notice-danger">
          <h2>{t('fuzzy.fixErrors')}</h2>
          <ul>{validation.errors.map((error, index) => <li key={index}>{error}</li>)}</ul>
        </section>
      )}

      <div className="fuzzy-layout">
        <div className="fuzzy-main">
          <section className="stack">
            <div className="fuzzy-heading">
              <h2>{t('fuzzy.zones')}</h2>
              <label>
                {t('trigger.sensor')}
                <select className="control" value={selectedSensor} onChange={(event) => setSelectedSensor(event.target.value)}>{sensorOptions}</select>
              </label>
            </div>
            <p className="muted">{t('fuzzy.zonesHint')}</p>
            <ZoneGraph
              key={selectedSensor}
              label={t('fuzzy.graphLabel', { sensor: formatSensorLabel(selectedSensor) })}
              unit={getSensorUnit(selectedSensor)}
              zones={sensorZones}
              scale={scaleOf(selectedSensor)}
              value={inputs[selectedSensor]}
              onChange={(index, parameters) => updateZone(index, { parameters })}
            />
            <div>
              {sensorZones.map(({ zone, index }, order) => (
                <div key={index} className="zone-row">
                  <label className="field zone-name" style={{ color: zoneColor(order) }}>
                    {t('fuzzy.zone')}
                    <input className="control" value={zone.name} aria-invalid={validation.invalidMfIndexes.includes(index)} onChange={(event) => renameZone(index, event.target.value)} />
                  </label>
                  <label className="field zone-shape">
                    {t('fuzzy.shape')}
                    <select
                      className="control"
                      value={zone.type}
                      onChange={(event) => {
                        const type = event.target.value as MembershipType
                        updateZone(index, { type, parameters: defaultParameters(type, ...scaleOf(selectedSensor)) })
                      }}
                    >
                      {MEMBERSHIP_TYPES.map((type) => <option key={type} value={type}>{t(MEMBERSHIP_SPECS[type].labelKey)}</option>)}
                    </select>
                  </label>
                  <div className="zone-parameters">
                    {zone.parameters.map((parameter, i) => (
                      <label key={i} className="field">
                        {t(MEMBERSHIP_SPECS[zone.type].paramKeys[i])}
                        <NumberField
                          value={parameter}
                          invalid={validation.invalidMfParamIndexesMap[index]?.includes(i)}
                          onChange={(value) => updateZone(index, { parameters: zone.parameters.map((p, j) => (j === i ? value : p)) })}
                        />
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="link link-danger"
                    aria-label={`${t('common.remove')}, ${zone.name}`}
                    onClick={() => update({ ...config, membershipFunctions: zones.filter((_, i) => i !== index) })}
                  >
                    {t('common.remove')}
                  </button>
                </div>
              ))}
              {sensorZones.length === 0 && <p className="hint">{t('fuzzy.noZones')}</p>}
              <button type="button" className="link" onClick={addZone}>{t('fuzzy.addZone')}</button>
            </div>
          </section>

          <section className="stack">
            <h2>{t('fuzzy.rules')}</h2>
            <p className="muted">{t('fuzzy.rulesHint')}</p>
            {rules.map((rule, index) => (
              <FuzzyRuleCard
                key={index}
                rule={rule}
                zones={zones}
                sensorOptions={sensorOptions}
                defaultSensor={selectedSensor}
                targetDeviceId={targetDeviceId}
                strength={strengths[index]}
                nameInvalid={validation.invalidRuleNameIndexes.includes(index)}
                valueInvalid={validation.invalidRuleActionIndexes.includes(index)}
                urlInvalid={validation.invalidRuleUrlIndexes.includes(index)}
                invalidConditions={validation.invalidRuleConditionIndexes[index] ?? []}
                onChange={(change) => updateRule(index, change)}
                onActionChange={(change: Partial<Action>) => updateRule(index, { action: { ...rule.action, ...change } })}
                onRemove={() => update({ ...config, rules: rules.filter((_, i) => i !== index) })}
              />
            ))}
            {rules.length === 0 && <p className="hint">{t('fuzzy.noRules')}</p>}
            <button type="button" className="button align-start" onClick={addRule}>{t('fuzzy.addRule')}</button>
          </section>

          <section>
            <button type="button" className="link" aria-expanded={jsonOpen} onClick={() => setJsonOpen(!jsonOpen)}>
              {jsonOpen ? t('fuzzy.hideJson') : t('fuzzy.showJson')}
            </button>
            {jsonOpen && (
              <div className="stack-small">
                <textarea
                  className="control json"
                  aria-label={t('fuzzy.json')}
                  spellCheck={false}
                  rows={14}
                  value={jsonDraft ?? JSON.stringify(config, null, 2)}
                  onChange={(event) => {
                    const text = event.target.value
                    const parsed = parseFuzzyConfig(text, sensorId)
                    if (parsed) update(parsed)
                    // Keep the text as typed; reformatting it would move the cursor.
                    setJsonDraft(text)
                  }}
                />
              </div>
            )}
            {/* Also while hidden, because an invalid draft blocks saving. */}
            {isDraftInvalid
              ? <p role="status" className="error-text">{t('fuzzy.jsonInvalid')}</p>
              : jsonOpen && <p role="status" className="muted">{t('fuzzy.jsonValid')}</p>}
          </section>
        </div>

        <FuzzyTestPanel
          sensors={testedSensors}
          zones={zones}
          rules={rules}
          strengths={strengths}
          inputs={inputs}
          targetDeviceId={targetDeviceId}
          scaleOf={scaleOf}
          onInput={(id, value) => setInputs((previous) => ({ ...previous, [id]: value }))}
          onReset={() => setInputs(currentValues)}
        />
      </div>
    </>
  )
}
