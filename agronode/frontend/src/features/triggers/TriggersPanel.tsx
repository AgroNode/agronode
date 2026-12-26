import { useRef, useState } from 'react'
import { Dialog } from '../../components/Dialog'
import { useI18n } from '../../i18n'
import type { TriggerListItem } from '../../types/telemetry'
import { formatLimit, formatRange, formatSensorLabel, formatSensorOption, getSensorUnit } from '../sensors/format'
import { limitState } from '../sensors/limits'
import { NoSensors } from '../sensors/SensorsPanel'
import type { SensorSnapshot } from '../telemetry/readings'
import type { useTriggerEditor } from './useTriggerEditor'

type Props = {
  deviceId: string
  devices: string[]
  sensors: string[]
  snapshot: SensorSnapshot
  editor: ReturnType<typeof useTriggerEditor>
  onPreview: (sensorId: string) => void
  onEditFuzzy: (sensorId: string) => void
}

export function TriggersPanel({ deviceId, devices, sensors, snapshot, editor, onPreview, onEditFuzzy }: Props) {
  const { t } = useI18n()
  const [sensorToDelete, setSensorToDelete] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const {
    activeTriggerSensor, setSelectedTriggerSensor, targetTriggerDeviceId, setTargetTriggerDeviceId,
    minThresholdInput, setMinThresholdInput, maxThresholdInput, setMaxThresholdInput,
    triggerMessage, triggerError, isSavingTrigger, deviceTriggers, isLoadingTriggers, deletingSensor,
    handleSaveTrigger, handleEditTrigger, handleDeleteTrigger,
  } = editor

  if (sensors.length === 0 && deviceTriggers.length === 0) return <NoSensors />

  const target = targetTriggerDeviceId || deviceId
  const targets = [...new Set([...devices, target])]
  const unit = getSensorUnit(activeTriggerSensor)

  const edit = (trigger: TriggerListItem) => {
    handleEditTrigger(trigger)
    formRef.current?.scrollIntoView({ block: 'center' })
    formRef.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true })
  }

  const describeState = (trigger: TriggerListItem) => {
    if (trigger.min === undefined && trigger.max === undefined) return { text: t('trigger.fuzzyOnly'), className: 'muted' }
    const value = snapshot[trigger.sensorId]?.value
    if (value === undefined) return { text: t('sensorsTab.noReading'), className: 'muted' }
    const state = limitState(value, trigger)
    if (state === 'ok') return { text: t('trigger.inRange'), className: 'state-ok' }
    return { text: t(state === 'above' ? 'trigger.above' : 'trigger.below'), className: 'state-alarm' }
  }

  return (
    <>
      {sensors.length > 0 && (
        <form ref={formRef} className="rule-form" onSubmit={handleSaveTrigger} noValidate>
          <h2>{t('trigger.title', { sensor: formatSensorOption(activeTriggerSensor, sensors) })}</h2>
          <div className="rule-sentence">
            <label>
              <span>{t('trigger.when')}</span>
              <select className="control" aria-label={t('trigger.sensor')} value={activeTriggerSensor} onChange={(event) => setSelectedTriggerSensor(event.target.value)}>
                {sensors.map((id) => <option key={id} value={id}>{formatSensorOption(id, sensors)}</option>)}
              </select>
            </label>
            <label className="rule-limit">
              <span>{t('trigger.fallsBelow')}</span>
              <input className="control" type="number" step="any" aria-label={t('trigger.min')} placeholder={t('trigger.without')} value={minThresholdInput} onChange={(event) => setMinThresholdInput(event.target.value)} />
            </label>
            <label className="rule-limit">
              <span>{t('trigger.exceeds')}</span>
              <input className="control" type="number" step="any" aria-label={t('trigger.max')} placeholder={t('trigger.without')} value={maxThresholdInput} onChange={(event) => setMaxThresholdInput(event.target.value)} />
              {unit && <span className="rule-unit">{unit}</span>}
            </label>
            <label>
              <span>{t('trigger.activate')}</span>
              <select className="control" aria-label={t('trigger.targetDevice')} value={target} onChange={(event) => setTargetTriggerDeviceId(event.target.value)}>
                {targets.map((id) => <option key={id} value={id}>{id}</option>)}
              </select>
            </label>
          </div>
          <div className="rule-actions">
            <button type="submit" className="button button-primary" disabled={isSavingTrigger}>
              {isSavingTrigger ? t('common.saving') : t('trigger.save')}
            </button>
            <button type="button" className="button" onClick={() => onEditFuzzy(activeTriggerSensor)}>{t('trigger.openFuzzy')}</button>
            <span role="status" className={triggerError ? 'error-text' : 'state-ok'}>{triggerError || triggerMessage}</span>
          </div>
        </form>
      )}

      <section className="stack-small">
        <h2>{t('trigger.configured')}</h2>
        {isLoadingTriggers && deviceTriggers.length === 0 && <p role="status">{t('trigger.loading')}</p>}
        {!isLoadingTriggers && deviceTriggers.length === 0 && <p className="hint">{t('trigger.none')}</p>}
        {deviceTriggers.length > 0 && (
          <table className="table rules-table">
            <thead>
              <tr>
                <th scope="col">{t('trigger.sensor')}</th>
                <th scope="col">{t('trigger.min')}</th>
                <th scope="col">{t('trigger.max')}</th>
                <th scope="col">{t('trigger.target')}</th>
                <th scope="col">{t('trigger.state')}</th>
                <th scope="col">{t('trigger.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {deviceTriggers.map((trigger) => {
                const { sensorId, min, max } = trigger
                const label = formatSensorLabel(sensorId)
                const state = describeState(trigger)
                const triggerTarget = trigger.targetDeviceId ?? deviceId
                const isDeleting = deletingSensor === sensorId
                return (
                  <tr key={sensorId}>
                    <th scope="row">
                      {label}
                      <span className="rule-summary">
                        {[formatRange(min, max, sensorId), triggerTarget].filter(Boolean).join(', ')}
                      </span>
                    </th>
                    <td className="cell-wide">{min === undefined ? t('trigger.without') : formatLimit(min, sensorId)}</td>
                    <td className="cell-wide">{max === undefined ? t('trigger.without') : formatLimit(max, sensorId)}</td>
                    <td className="cell-wide">{triggerTarget}</td>
                    <td className={`cell-state ${state.className}`}>{state.text}</td>
                    <td className="cell-links">
                      <button type="button" className="link" aria-label={`${t('common.edit')}, ${label}`} disabled={isDeleting} onClick={() => edit(trigger)}>{t('common.edit')}</button>
                      <button type="button" className="link" aria-label={`${t('common.preview')}, ${label}`} onClick={() => onPreview(sensorId)}>{t('common.preview')}</button>
                      <button type="button" className="link link-danger" aria-label={`${t('common.delete')}, ${label}`} disabled={isDeleting} onClick={() => setSensorToDelete(sensorId)}>
                        {isDeleting ? t('common.deleting') : t('common.delete')}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      {sensorToDelete && (
        <Dialog
          title={t('trigger.deleteTitle', { sensor: formatSensorLabel(sensorToDelete) })}
          closeLabel={t('common.cancel')}
          onClose={() => setSensorToDelete('')}
        >
          <p>{t('trigger.deleteText')}</p>
          <button
            type="button"
            className="button button-danger"
            onClick={() => { setSensorToDelete(''); void handleDeleteTrigger(sensorToDelete) }}
          >
            {t('trigger.deleteConfirm')}
          </button>
        </Dialog>
      )}
    </>
  )
}
