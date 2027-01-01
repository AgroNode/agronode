import { lazy, Suspense, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useI18n } from '../../i18n'
import type { Corner } from '../../types/map'
import { ConfirmDialog } from '../management/ConfirmDialog'
import { useAction } from '../management/useAction'
import { saveBoundary } from './api'
import { DeviceState } from './DeviceState'
import { placeDevices, type MapZone } from './map'
import type { DeviceNow } from './zones'

const ZoneMap = lazy(() => import('./ZoneMap'))
const MAX_CORNERS = 200

type Props = { zones: MapZone[]; devices: DeviceNow[]; canEdit: boolean; onOpenDevice: (deviceId: string) => void }
type Selection = { deviceId: string } | { zoneId: number }

export function ZoneMapPanel({ zones, devices, canEdit, onOpenDevice }: Props) {
  const { t } = useI18n()
  const [selection, setSelection] = useState<Selection | null>(null)
  const [draft, setDraft] = useState<Corner[] | null>(null)
  const { placed, missing } = placeDevices(zones, devices)

  return (
    <section className="stack" aria-label={t('zones.map')}>
      {canEdit && zones.length > 0 && <BoundaryEditor zones={zones} draft={draft} onDraftChange={(next) => { setDraft(next); setSelection(null) }} />}
      <div className="map-frame">
        <Suspense fallback={<p role="status" className="map">{t('overview.loading')}</p>}>
          <ZoneMap
            zones={zones}
            devices={placed}
            draft={draft}
            onAddCorner={(corner) => setDraft((corners) => (corners && corners.length < MAX_CORNERS ? [...corners, corner] : corners))}
            onSelectDevice={(deviceId) => setSelection({ deviceId })}
            onSelectZone={(zoneId) => setSelection({ zoneId })}
          />
        </Suspense>
        {selection && !draft && <Details selection={selection} zones={zones} devices={devices} onOpenDevice={onOpenDevice} onClose={() => setSelection(null)} />}
      </div>
      {placed.length + missing.length > 0 && (
        <ul className="map-legend">
          <li className="map-key map-device-online">{t('device.online')}</li>
          <li className="map-key map-device-alarm">{t('zones.alarm')}</li>
          <li className="map-key map-device-offline">{t('device.offline')}</li>
        </ul>
      )}
      {missing.length > 0 && (
        <p className="hint">{t('zones.notOnMap', { devices: missing.map(({ deviceId }) => deviceId).join(', ') })}</p>
      )}
    </section>
  )
}

function Details({ selection, zones, devices, onOpenDevice, onClose }: { selection: Selection; zones: MapZone[]; devices: DeviceNow[]; onOpenDevice: (deviceId: string) => void; onClose: () => void }) {
  const { t } = useI18n()
  const shown = devices.filter((device) => ('deviceId' in selection ? device.deviceId === selection.deviceId : device.zoneId === selection.zoneId))
  const zoneId = 'zoneId' in selection ? selection.zoneId : shown[0]?.zoneId
  const gps = 'deviceId' in selection ? shown[0]?.gps : undefined
  return (
    <div className="map-details" role="status">
      <p className="muted">{zones.find(({ id }) => id === zoneId)?.path ?? t('location.none')}</p>
      {shown.length === 0 && <p className="muted">{t('zones.noDevices')}</p>}
      {shown.map((device) => <DeviceState key={device.deviceId} device={device} onOpen={onOpenDevice} />)}
      {'deviceId' in selection && <p className="sensor-id">{gps ? `GPS: ${gps.lat.toFixed(5)}, ${gps.lon.toFixed(5)}` : t('zones.zoneMiddle')}</p>}
      <button type="button" className="button align-start" onClick={onClose}>{t('common.close')}</button>
    </div>
  )
}

function BoundaryEditor({ zones, draft, onDraftChange }: { zones: MapZone[]; draft: Corner[] | null; onDraftChange: (draft: Corner[] | null) => void }) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const { isBusy, error, run } = useAction()
  const [selectedId, setSelectedId] = useState<number>()
  const [isDeleting, setIsDeleting] = useState(false)
  // Starts with the first zone that still has to be drawn.
  const zone = zones.find(({ id }) => id === selectedId) ?? zones.find(({ boundary }) => !boundary) ?? zones[0]
  const reload = () => queryClient.invalidateQueries({ queryKey: ['locations'] })

  async function save(corners: Corner[]) {
    const isSaved = await run(async () => {
      await saveBoundary(zone.id, corners)
      await reload()
    })
    if (isSaved) onDraftChange(null)
  }

  if (draft) {
    return (
      <div className="stack-small">
        <p role="status">{t('zones.drawHint', { zone: zone.name })}</p>
        {error && <p role="alert" className="error-text">{error}</p>}
        <div className="map-tools">
          <button type="button" className="button button-primary" disabled={isBusy || draft.length < 3} onClick={() => { void save(draft) }}>{isBusy ? t('common.saving') : t('manage.save')}</button>
          <button type="button" className="button" disabled={isBusy || draft.length === 0} onClick={() => onDraftChange(draft.slice(0, -1))}>{t('zones.undo')}</button>
          <button type="button" className="button" disabled={isBusy} onClick={() => onDraftChange(null)}>{t('common.cancel')}</button>
        </div>
      </div>
    )
  }
  return (
    <div className="map-tools">
      <select className="control" aria-label={t('zones.choose')} value={zone.id} onChange={(event) => setSelectedId(Number(event.target.value))}>
        {zones.map(({ id, path, boundary }) => <option key={id} value={id}>{boundary ? path : `${path} (${t('zones.notDrawn')})`}</option>)}
      </select>
      <button type="button" className="button button-primary" onClick={() => { setSelectedId(zone.id); onDraftChange([]) }}>{t(zone.boundary ? 'zones.redraw' : 'zones.draw')}</button>
      {zone.boundary && <button type="button" className="button button-danger" onClick={() => { setSelectedId(zone.id); setIsDeleting(true) }}>{t('zones.erase')}</button>}
      {isDeleting && (
        <ConfirmDialog
          title={t('zones.erase')}
          text={t('zones.eraseText', { zone: zone.name })}
          confirmLabel={t('zones.erase')}
          isDanger
          onConfirm={() => saveBoundary(zone.id, null)}
          onDone={() => { setIsDeleting(false); void reload() }}
          onClose={() => setIsDeleting(false)}
        />
      )}
    </div>
  )
}
