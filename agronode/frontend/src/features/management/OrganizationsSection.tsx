import { useState, type FormEvent } from 'react'
import { Dialog } from '../../components/Dialog'
import { useI18n } from '../../i18n'
import type { Farm } from '../../types/location'
import { AccountsDialog } from './AccountsDialog'
import { createOrganization, deleteOrganization, renameOrganization, type ManagedOrganization } from './api'
import { ConfirmDialog } from './ConfirmDialog'
import { LocationsDialog } from './LocationsDialog'
import { useAction } from './useAction'

type Props = {
  organizations: ManagedOrganization[]
  farms: Farm[]
  onChanged: () => void
  onAccountsChanged: () => void
  onLocationsChanged: () => void
}
type OpenDialog = { kind: 'locations' | 'accounts' | 'rename' | 'delete'; organization: ManagedOrganization }

export function OrganizationsSection({ organizations, farms, onChanged, onAccountsChanged, onLocationsChanged }: Props) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const [dialog, setDialog] = useState<OpenDialog | null>(null)
  const { isBusy, error, run } = useAction()
  const close = () => setDialog(null)

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()
    if (await run(() => createOrganization(name), 'manage.nameTaken')) {
      setName('')
      onChanged()
    }
  }

  return (
    <section className="stack">
      <h2>{t('manage.organizations')}</h2>
      <form className="manage-form" onSubmit={(event) => { void handleCreate(event) }}>
        <label className="field">
          {t('manage.newOrganization')}
          <input className="control" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="submit" className="button button-primary" disabled={isBusy || !name.trim()}>
          {isBusy ? t('common.saving') : t('manage.add')}
        </button>
      </form>
      {error && <p role="alert" className="error-text">{error}</p>}

      <table className="table manage-table">
        <thead>
          <tr>
            <th scope="col">{t('dash.organization')}</th>
            <th scope="col">{t('manage.contents')}</th>
            <th scope="col">{t('trigger.actions')}</th>
          </tr>
        </thead>
        <tbody>
          {organizations.map((organization) => (
            <tr key={organization.id}>
              <th scope="row">{organization.name}</th>
              <td>{t('manage.counts', { devices: organization.deviceCount, users: organization.userCount })}</td>
              <td className="cell-links">
                <button type="button" className="link" aria-label={`${t('manage.locations')}, ${organization.name}`} onClick={() => setDialog({ kind: 'locations', organization })}>{t('manage.locations')}</button>
                <button type="button" className="link" aria-label={`${t('manage.accounts')}, ${organization.name}`} onClick={() => setDialog({ kind: 'accounts', organization })}>{t('manage.accounts')}</button>
                <button type="button" className="link" aria-label={`${t('manage.rename')}, ${organization.name}`} onClick={() => setDialog({ kind: 'rename', organization })}>{t('manage.rename')}</button>
                <button type="button" className="link link-danger" aria-label={`${t('common.delete')}, ${organization.name}`} onClick={() => setDialog({ kind: 'delete', organization })}>{t('common.delete')}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {dialog?.kind === 'locations' && (
        <LocationsDialog
          organization={dialog.organization}
          farms={farms.filter(({ organizationId }) => organizationId === dialog.organization.id)}
          onChanged={onLocationsChanged}
          onClose={close}
        />
      )}
      {dialog?.kind === 'accounts' && <AccountsDialog organization={dialog.organization} onChanged={onAccountsChanged} onClose={close} />}
      {dialog?.kind === 'rename' && <RenameDialog organization={dialog.organization} onDone={() => { close(); onChanged() }} onClose={close} />}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title={t('manage.deleteTitle', { name: dialog.organization.name })}
          text={t('manage.deleteText')}
          confirmLabel={t('common.delete')}
          isDanger
          conflict="manage.notEmpty"
          onConfirm={() => deleteOrganization(dialog.organization.id)}
          onDone={() => { close(); onChanged() }}
          onClose={close}
        />
      )}
    </section>
  )
}

function RenameDialog({ organization, onDone, onClose }: { organization: ManagedOrganization; onDone: () => void; onClose: () => void }) {
  const { t } = useI18n()
  const [name, setName] = useState(organization.name)
  const { isBusy, error, run } = useAction()

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (await run(() => renameOrganization(organization.id, name), 'manage.nameTaken')) onDone()
  }

  return (
    <Dialog title={t('manage.renameTitle', { name: organization.name })} closeLabel={t('common.cancel')} onClose={onClose}>
      <form className="manage-form" onSubmit={(event) => { void handleSubmit(event) }}>
        <label className="field">
          {t('manage.name')}
          <input className="control" required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <button type="submit" className="button button-primary" disabled={isBusy || !name.trim()}>
          {isBusy ? t('common.saving') : t('manage.save')}
        </button>
      </form>
      {error && <p role="alert" className="error-text">{error}</p>}
    </Dialog>
  )
}
