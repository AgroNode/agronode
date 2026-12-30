import { useState } from 'react'
import { Dialog } from '../../components/Dialog'
import { useI18n, type TranslationKey } from '../../i18n'
import type { Farm } from '../../types/location'
import { listZones, LocationFilter, useLocationFilter } from '../locations'
import {
  issueDeviceToken, moveDevice, setDeviceLifecycle, setDeviceZone,
  type IssuedToken, type Lifecycle, type ManagedDevice, type ManagedOrganization,
} from './api'
import { ConfirmDialog } from './ConfirmDialog'
import { useAction } from './useAction'

type Props = {
  devices: ManagedDevice[]
  organizations: ManagedOrganization[]
  farms: Farm[]
  onZoneChanged: (deviceId: string, zoneId: number | null) => void
  onChanged: () => void
  /** The device left its organization, so the dashboard may no longer show it. */
  onMoved: () => void
}
type OpenDialog =
  | { kind: 'add' }
  | { kind: 'disable' | 'enable' | 'revoke'; device: ManagedDevice }
  | { kind: 'move'; device: ManagedDevice; target: ManagedOrganization }

const LIFECYCLE_CHANGES = {
  disable: { status: 'disabled', title: 'manage.disableTitle', text: 'manage.disableText', confirm: 'manage.disable' },
  enable: { status: 'active', title: 'manage.enableTitle', text: 'manage.enableText', confirm: 'manage.enable' },
  revoke: { status: 'revoked', title: 'manage.revokeTitle', text: 'manage.revokeText', confirm: 'manage.revoke' },
} as const satisfies Record<string, { status: Lifecycle; title: TranslationKey; text: TranslationKey; confirm: TranslationKey }>

export function DevicesSection({ devices, organizations, farms, onZoneChanged, onChanged, onMoved }: Props) {
  const { t } = useI18n()
  const [dialog, setDialog] = useState<OpenDialog | null>(null)
  const [savingZone, setSavingZone] = useState<{ deviceId: string; zoneId: number | null } | null>(null)
  const { isBusy, error, run } = useAction()
  const { filter, setFilter, placeOf, matches } = useLocationFilter(farms)
  const zones = listZones(farms)
  const shown = devices.filter(({ zoneId }) => matches(zoneId))
  const close = () => setDialog(null)

  const handleZoneChange = async (deviceId: string, zoneId: number | null) => {
    setSavingZone({ deviceId, zoneId })
    if (await run(() => setDeviceZone(deviceId, zoneId))) onZoneChanged(deviceId, zoneId)
    setSavingZone(null)
  }

  return (
    <section className="stack">
      <div className="fuzzy-heading">
        <h2>{t('device.list')}</h2>
        <button type="button" className="button button-primary" onClick={() => setDialog({ kind: 'add' })}>{t('manage.addDevice')}</button>
      </div>
      {farms.length > 0 && devices.length > 0 && (
        <div className="manage-filter"><LocationFilter farms={farms} value={filter} onChange={setFilter} /></div>
      )}
      {error && <p role="alert" className="error-text">{error}</p>}
      {shown.length === 0 ? <p className="muted">{t(devices.length === 0 ? 'device.none' : 'location.empty')}</p> : (
        <table className="table manage-table">
          <thead>
            <tr>
              <th scope="col">{t('device.label')}</th>
              <th scope="col">{t('dash.organization')}</th>
              <th scope="col">{t('location.label')}</th>
              <th scope="col">{t('manage.access')}</th>
              <th scope="col">{t('trigger.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((device) => {
              const { deviceId, lifecycleStatus = 'pending' } = device
              return (
                <tr key={deviceId}>
                  <th scope="row" className="manage-device">{deviceId}<span className="sensor-id">{device.hardwareId}</span></th>
                  <td>
                    <select
                      className="control"
                      aria-label={`${t('dash.organization')}, ${deviceId}`}
                      value={device.organizationId ?? ''}
                      onChange={(event) => {
                        const target = organizations.find(({ id }) => id === Number(event.target.value))
                        if (target) setDialog({ kind: 'move', device, target })
                      }}
                    >
                      {!device.organizationId && <option value="">{t('manage.noOrganization')}</option>}
                      {organizations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                    </select>
                  </td>
                  <td>
                    <select
                      className="control"
                      aria-label={`${t('location.label')}, ${deviceId}`}
                      disabled={isBusy}
                      value={(savingZone?.deviceId === deviceId ? savingZone.zoneId : placeOf(device.zoneId)?.zoneId) ?? ''}
                      onChange={(event) => { void handleZoneChange(deviceId, event.target.value === '' ? null : Number(event.target.value)) }}
                    >
                      <option value="">{t('location.none')}</option>
                      {zones.filter(({ organizationId }) => organizationId === device.organizationId)
                        .map(({ zoneId, path }) => <option key={zoneId} value={zoneId}>{path}</option>)}
                    </select>
                  </td>
                  <td>{t(`manage.state.${lifecycleStatus}` satisfies TranslationKey)}</td>
                  <td className="cell-links">
                    {lifecycleStatus === 'active' && (
                      <button type="button" className="link" aria-label={`${t('manage.disable')}, ${deviceId}`} onClick={() => setDialog({ kind: 'disable', device })}>{t('manage.disable')}</button>
                    )}
                    {lifecycleStatus === 'disabled' && (
                      <button type="button" className="link" aria-label={`${t('manage.enable')}, ${deviceId}`} onClick={() => setDialog({ kind: 'enable', device })}>{t('manage.enable')}</button>
                    )}
                    {lifecycleStatus !== 'revoked' && (
                      <button type="button" className="link link-danger" aria-label={`${t('manage.revoke')}, ${deviceId}`} onClick={() => setDialog({ kind: 'revoke', device })}>{t('manage.revoke')}</button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      {dialog?.kind === 'add' && <AddDeviceDialog organizations={organizations} farms={farms} onClose={close} />}
      {dialog?.kind === 'move' && (
        <ConfirmDialog
          title={t('manage.moveTitle', { name: dialog.target.name })}
          text={t('manage.moveText', { device: dialog.device.deviceId })}
          confirmLabel={t('manage.move')}
          conflict="manage.linked"
          onConfirm={() => moveDevice(dialog.device.deviceId, dialog.target.id)}
          onDone={() => { close(); onMoved() }}
          onClose={close}
        />
      )}
      {(dialog?.kind === 'disable' || dialog?.kind === 'enable' || dialog?.kind === 'revoke') && (
        <ConfirmDialog
          title={t(LIFECYCLE_CHANGES[dialog.kind].title)}
          text={t(LIFECYCLE_CHANGES[dialog.kind].text, { device: dialog.device.deviceId })}
          confirmLabel={t(LIFECYCLE_CHANGES[dialog.kind].confirm)}
          isDanger={dialog.kind !== 'enable'}
          onConfirm={() => setDeviceLifecycle(dialog.device.deviceId, LIFECYCLE_CHANGES[dialog.kind].status)}
          onDone={() => { close(); onChanged() }}
          onClose={close}
        />
      )}
    </section>
  )
}

function AddDeviceDialog({ organizations, farms, onClose }: { organizations: ManagedOrganization[]; farms: Farm[]; onClose: () => void }) {
  const { t, locale } = useI18n()
  const [organizationId, setOrganizationId] = useState(organizations[0]?.id ?? 0)
  const [zoneId, setZoneId] = useState<number>()
  const zones = listZones(farms).filter((zone) => zone.organizationId === organizationId)
  const [issued, setIssued] = useState<IssuedToken | null>(null)
  const [isCopied, setIsCopied] = useState(false)
  const { isBusy, error, run } = useAction()

  return (
    <Dialog title={t('manage.addDevice')} closeLabel={t('common.close')} onClose={onClose}>
      {issued ? (
        <>
          <p>{t('manage.tokenText')}</p>
          <label className="field">
            {t('manage.token')}
            <input className="control json" readOnly value={issued.provisioningToken} onFocus={(event) => event.target.select()} />
          </label>
          <p className="muted">{t('manage.tokenExpires', { time: new Date(issued.expiresAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) })}</p>
          {/* Browsers allow copying only on HTTPS and localhost. */}
          {navigator.clipboard && (
            <button
              type="button"
              className="button button-primary align-start"
              onClick={() => { navigator.clipboard.writeText(issued.provisioningToken).then(() => setIsCopied(true), () => setIsCopied(false)) }}
            >
              {t(isCopied ? 'manage.copied' : 'manage.copy')}
            </button>
          )}
        </>
      ) : (
        <>
          <p>{t('manage.addDeviceText')}</p>
          <label className="field">
            {t('dash.organization')}
            <select className="control" value={organizationId} onChange={(event) => { setOrganizationId(Number(event.target.value)); setZoneId(undefined) }}>
              {organizations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          {zones.length > 0 && (
            <label className="field">
              {t('location.label')}
              <select className="control" value={zoneId ?? ''} onChange={(event) => setZoneId(event.target.value === '' ? undefined : Number(event.target.value))}>
                <option value="">{t('location.none')}</option>
                {zones.map((zone) => <option key={zone.zoneId} value={zone.zoneId}>{zone.path}</option>)}
              </select>
            </label>
          )}
          {error && <p role="alert" className="error-text">{error}</p>}
          <button
            type="button"
            className="button button-primary align-start"
            disabled={isBusy || !organizationId}
            onClick={() => { void run(async () => setIssued(await issueDeviceToken(organizationId, zoneId))) }}
          >
            {isBusy ? t('common.saving') : t('manage.createToken')}
          </button>
        </>
      )}
    </Dialog>
  )
}
