import { useI18n } from '../../i18n'
import { formatSensorLabel } from '../sensors/format'
import type { TriggerEvent } from '../telemetry/triggerTransitions'
import { FuzzyTriggerEditor } from './FuzzyTriggerEditor'
import { TriggerEventsPanel } from './TriggerEventsPanel'
import type { useTriggerEditor } from './useTriggerEditor'
import type { useTriggerPreview } from './useTriggerPreview'

type Props = {
  deviceId: string
  devices: string[]
  availableSensors: string[]
  editor: ReturnType<typeof useTriggerEditor>
  preview: ReturnType<typeof useTriggerPreview>
  getSensorValue: (sensorId: string) => number | undefined
  activeEvent: TriggerEvent | null
  events: TriggerEvent[]
}

export function TriggersPanel({
  deviceId, devices, availableSensors, editor, preview, getSensorValue, activeEvent, events,
}: Props) {
  const { t } = useI18n()
  const {
    activeTriggerSensor, setSelectedTriggerSensor, targetTriggerDeviceId, setTargetTriggerDeviceId,
    minThresholdInput, setMinThresholdInput, maxThresholdInput, setMaxThresholdInput,
    triggerMessage, triggerError, isSavingTrigger, deviceTriggers, isLoadingTriggers, deletingSensor,
    showFuzzyEditor, setShowFuzzyEditor, savedFuzzyConfig, setSavedFuzzyConfig,
    fuzzyConfigLoadedFor, setFuzzyConfigLoadedFor, isFuzzyValid, setIsFuzzyValid,
    handleSaveTrigger, handleEditTrigger, handleDeleteTrigger,
  } = editor

  return (
    <section className="dashboard-tab-panel">
      <section className="trigger-panel dashboard-card">
        <div className="trigger-panel-header">
          <div>
            <p className="dashboard-card-eyebrow">{t('trigger.eyebrow')}</p>
            <h2 className="trigger-title">{t('trigger.title')}</h2>
          </div>
          <p className="dashboard-card-copy">{t('trigger.copy')}</p>
        </div>

        <form className="trigger-form" onSubmit={handleSaveTrigger}>
          <label className="trigger-field">
            <span>{t('trigger.sensor')}</span>
            <select
              value={activeTriggerSensor}
              onChange={(event) => setSelectedTriggerSensor(event.target.value)}
              disabled={availableSensors.length === 0}
            >
              {availableSensors.length === 0 && <option value="temperature">{t('trigger.defaultSensor')}</option>}
              {availableSensors.map((sensorKey) => (
                <option key={sensorKey} value={sensorKey}>{formatSensorLabel(sensorKey)}</option>
              ))}
            </select>
          </label>
          <label className="trigger-field">
            <span>{t('chart.min')}</span>
            <input type="number" step="0.1" value={minThresholdInput} onChange={(event) => setMinThresholdInput(event.target.value)} />
          </label>
          <label className="trigger-field">
            <span>{t('chart.max')}</span>
            <input type="number" step="0.1" value={maxThresholdInput} onChange={(event) => setMaxThresholdInput(event.target.value)} />
          </label>
          <label className="trigger-field">
            <span>{t('trigger.targetDevice')}</span>
            <select
              value={targetTriggerDeviceId || deviceId}
              onChange={(event) => setTargetTriggerDeviceId(event.target.value)}
              disabled={devices.length === 0}
            >
              {devices.map((id) => <option key={id} value={id}>{id}</option>)}
            </select>
          </label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button type="submit" disabled={isSavingTrigger || !deviceId || (savedFuzzyConfig !== null && !isFuzzyValid)}>
              {isSavingTrigger ? t('common.saving') : t('trigger.save')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (showFuzzyEditor) setFuzzyConfigLoadedFor('')
                setShowFuzzyEditor((show) => !show)
              }}
              disabled={!deviceId}
            >
              {showFuzzyEditor ? t('trigger.closeFuzzy') : t('trigger.openFuzzy')}
            </button>
          </div>
        </form>

        {showFuzzyEditor && deviceId && activeTriggerSensor &&
          fuzzyConfigLoadedFor === `${deviceId}:${activeTriggerSensor}` && (
          <div style={{ marginTop: 12 }}>
            <FuzzyTriggerEditor
              deviceId={deviceId}
              sensorId={activeTriggerSensor}
              availableSensors={availableSensors}
              initialFuzzyConfig={savedFuzzyConfig}
              onChange={(cfg) => setSavedFuzzyConfig(cfg)}
              onValidChange={(valid) => setIsFuzzyValid(valid)}
            />
          </div>
        )}

        <div className="trigger-list">
          <h3 className="trigger-list-title">{t('trigger.configured')}</h3>
          {isLoadingTriggers && <p className="dashboard-message">{t('trigger.loading')}</p>}
          {!isLoadingTriggers && deviceTriggers.length === 0 && <p className="dashboard-message">{t('trigger.none')}</p>}
          {!isLoadingTriggers && deviceTriggers.length > 0 && (
            <table className="trigger-table">
              <thead>
                <tr>
                  <th>{t('trigger.sensor')}</th>
                  <th>{t('chart.min')}</th>
                  <th>{t('chart.max')}</th>
                  <th>{t('trigger.targetDevice')}</th>
                  <th>{t('trigger.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {deviceTriggers.map((trigger) => (
                  <tr key={trigger.sensorId}>
                    <td>{formatSensorLabel(trigger.sensorId)}</td>
                    <td>{trigger.min !== undefined ? trigger.min : '-'}</td>
                    <td>{trigger.max !== undefined ? trigger.max : '-'}</td>
                    <td>{trigger.targetDeviceId ?? deviceId}</td>
                    <td className="trigger-actions-cell">
                      <button type="button" onClick={() => handleEditTrigger(trigger)} disabled={deletingSensor === trigger.sensorId}>
                        {t('common.edit')}
                      </button>
                      <button type="button" onClick={() => handleDeleteTrigger(trigger.sensorId)} disabled={deletingSensor === trigger.sensorId}>
                        {deletingSensor === trigger.sensorId ? t('common.deleting') : t('common.delete')}
                      </button>
                      <button
                        type="button"
                        onClick={() => { void preview.openPreview(trigger.sensorId, getSensorValue(trigger.sensorId)) }}
                        disabled={!deviceId}
                      >
                        {t('common.preview')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {triggerMessage && <p className="dashboard-message">{triggerMessage}</p>}
        {triggerError && <p className="dashboard-message">{triggerError}</p>}
      </section>

      <TriggerEventsPanel activeEvent={activeEvent} events={events} />
    </section>
  )
}

export function TriggerPreviewModal({ preview }: { preview: ReturnType<typeof useTriggerPreview> }) {
  const { t } = useI18n()
  const { preview: state, closePreview } = preview
  if (!state.open) return null
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="preview-modal-backdrop"
      onClick={closePreview}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex',
        alignItems: 'center', justifyContent: 'center', zIndex: 1200,
      }}
    >
      <div
        className="preview-modal-content"
        role="document"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#fff', borderRadius: 8, padding: 16, width: 'min(900px, 95%)',
          maxHeight: '80vh', overflow: 'auto', boxShadow: '0 8px 24px rgba(0,0,0,0.2)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>
            {t('trigger.previewTitle')} — {state.sensorId ? formatSensorLabel(state.sensorId) : ''}
          </h3>
          <div><button type="button" onClick={closePreview}>{t('common.close')}</button></div>
        </div>
        <div>
          {state.loading ? (
            <p>{t('trigger.previewLoading')}</p>
          ) : state.error ? (
            <div className="dashboard-message">{t('common.error')}: {state.error}</div>
          ) : (
            <pre style={{ maxHeight: '60vh', overflow: 'auto', background: '#f7f7f7', padding: 12 }}>
              {JSON.stringify(state.result, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </div>
  )
}
