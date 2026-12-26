import { Dialog } from '../../components/Dialog'
import { useI18n } from '../../i18n'
import type { TriggerListItem } from '../../types/telemetry'
import { formatLimit, formatRange, formatSensorLabel, withUnit } from '../sensors/format'
import { limitState } from '../sensors/limits'
import type { SensorSnapshot } from '../telemetry/readings'
import { DegreeBar } from './DegreeBar'
import type { useTriggerPreview } from './useTriggerPreview'

type Props = {
  deviceId: string
  preview: ReturnType<typeof useTriggerPreview>
  triggers: Record<string, TriggerListItem>
  snapshot: SensorSnapshot
}

export function TriggerPreviewModal({ deviceId, preview: { preview, closePreview }, triggers, snapshot }: Props) {
  const { t } = useI18n()
  if (!preview) return null

  const { sensorId, loading, result, error } = preview
  const trigger = triggers[sensorId]
  const target = trigger?.targetDeviceId ?? deviceId
  // The values the server calculated with, so the text and the bars always agree.
  const value = result?.input?.[sensorId] ?? snapshot[sensorId]?.value
  const state = value === undefined ? 'ok' : limitState(value, trigger)
  const hasLimits = trigger?.min !== undefined || trigger?.max !== undefined
  const activeRules = (result?.rules ?? []).filter((rule) => rule.strength > 0)
  const zoneGroups = Object.entries(result?.memberships ?? {})

  return (
    <Dialog
      title={t('trigger.previewTitle', { sensor: formatSensorLabel(sensorId) })}
      closeLabel={t('common.close')}
      onClose={closePreview}
    >
      <p className="preview-now">
        {value === undefined ? t('sensorsTab.noReading') : (
          <>{t('preview.now')} <strong className={state === 'ok' ? '' : 'state-alarm'}>{withUnit(value, sensorId)}</strong>.</>
        )}
        {' '}
        {hasLimits && value !== undefined && (state === 'above'
          ? t('preview.above', { max: formatLimit(trigger!.max!, sensorId) })
          : state === 'below'
            ? t('preview.below', { min: formatLimit(trigger!.min!, sensorId) })
            : t('preview.inRange', { range: formatRange(trigger?.min, trigger?.max, sensorId) }))}
      </p>

      {loading && <p role="status">{t('trigger.previewLoading')}</p>}
      {error && <p role="alert" className="error-text">{error}</p>}

      {zoneGroups.map(([zoneSensor, degrees]) => (
        <div key={zoneSensor} className="stack-small">
          <h3>{t('preview.zones')}{zoneGroups.length > 1 && `, ${formatSensorLabel(zoneSensor)}`}</h3>
          {Object.entries(degrees).map(([name, degree], index) => (
            <DegreeBar key={name} name={name} degree={degree} colorIndex={index} />
          ))}
        </div>
      ))}

      {!loading && !error && (
        <div className="preview-sends">
          <h3>{t('preview.sends')}</h3>
          {state !== 'ok' && <p>{t('preview.limitSends', { target })}</p>}
          {activeRules.map((rule) => (
            <p key={rule.name}>
              {t(rule.action.type === 'http' ? 'preview.httpSends' : 'preview.ruleSends', {
                rule: rule.name, strength: rule.strength.toFixed(2), target, value: rule.value.toFixed(2),
              })}
            </p>
          ))}
          {state === 'ok' && activeRules.length === 0 && <p>{t('preview.nothing')}</p>}
        </div>
      )}
    </Dialog>
  )
}
