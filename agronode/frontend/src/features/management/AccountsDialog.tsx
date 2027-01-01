import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Dialog } from '../../components/Dialog'
import { useI18n } from '../../i18n'
import { createUser, deleteUser, fetchUsers, setUserPassword, type ManagedOrganization, type ManagedUser } from './api'
import { useAction } from './useAction'

type Props = { organization: ManagedOrganization; onChanged: () => void; onClose: () => void }

export function AccountsDialog({ organization, onChanged, onClose }: Props) {
  const { t } = useI18n()
  const users = useQuery({ queryKey: ['management', 'users', organization.id], queryFn: () => fetchUsers(organization.id) })
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [selected, setSelected] = useState<{ kind: 'password' | 'delete'; user: ManagedUser } | null>(null)
  const [message, setMessage] = useState('')
  const { isBusy, error, run } = useAction()

  const finish = (text: string) => {
    setSelected(null)
    setMessage(text)
    onChanged()
  }

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()
    setMessage('')
    if (await run(() => createUser(organization.id, email, password), 'manage.emailTaken')) {
      setEmail('')
      setPassword('')
      finish(t('manage.accountAdded'))
    }
  }

  const handleSelected = async (newPassword: string) => {
    if (!selected) return
    const { kind, user } = selected
    setMessage('')
    if (await run(() => (kind === 'delete' ? deleteUser(user.id) : setUserPassword(user.id, newPassword)))) {
      finish(t(kind === 'delete' ? 'manage.accountDeleted' : 'manage.passwordChanged'))
    }
  }

  return (
    <Dialog title={t('manage.accountsTitle', { name: organization.name })} closeLabel={t('common.close')} onClose={onClose}>
      {users.isError && <p role="alert" className="error-text">{t('manage.loadFailed')}</p>}
      {users.data?.length === 0 && <p className="muted">{t('manage.noAccounts')}</p>}
      <ul className="manage-accounts">
        {users.data?.map((user) => (
          <li key={user.id}>
            <span>{user.email}</span>
            {user.role === 'admin' ? <span className="muted">{t('settings.administrator')}</span> : (
              <span className="cell-links">
                <button type="button" className="link" aria-label={`${t('manage.newPassword')}, ${user.email}`} onClick={() => setSelected({ kind: 'password', user })}>{t('manage.newPassword')}</button>
                <button type="button" className="link link-danger" aria-label={`${t('common.delete')}, ${user.email}`} onClick={() => setSelected({ kind: 'delete', user })}>{t('common.delete')}</button>
              </span>
            )}
          </li>
        ))}
      </ul>

      {selected ? (
        <SelectedAccount key={`${selected.kind}:${selected.user.id}`} {...selected} isBusy={isBusy} onSubmit={handleSelected} onCancel={() => setSelected(null)} />
      ) : (
        <form className="stack" onSubmit={(event) => { void handleCreate(event) }}>
          <h3>{t('manage.addAccount')}</h3>
          <label className="field">
            {t('login.email')}
            <input className="control" type="email" required autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <PasswordField value={password} onChange={setPassword} />
          <button type="submit" className="button button-primary align-start" disabled={isBusy}>{isBusy ? t('common.saving') : t('manage.add')}</button>
        </form>
      )}
      {error && <p role="alert" className="error-text">{error}</p>}
      <p role="status" className="state-ok">{message}</p>
    </Dialog>
  )
}

/** The password is visible, because the administrator has to pass it on. */
function PasswordField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useI18n()
  return (
    <label className="field">
      {t('login.password')}
      <input className="control" required minLength={8} maxLength={72} autoComplete="off" spellCheck={false} value={value} onChange={(event) => onChange(event.target.value)} />
      <span className="muted">{t('manage.passwordHint')}</span>
    </label>
  )
}

type SelectedProps = {
  kind: 'password' | 'delete'
  user: ManagedUser
  isBusy: boolean
  onSubmit: (password: string) => Promise<void>
  onCancel: () => void
}

function SelectedAccount({ kind, user, isBusy, onSubmit, onCancel }: SelectedProps) {
  const { t } = useI18n()
  const [password, setPassword] = useState('')
  const isDelete = kind === 'delete'
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); void onSubmit(password) }}>
      <h3>{t(isDelete ? 'manage.deleteAccountTitle' : 'manage.passwordTitle', { email: user.email })}</h3>
      <p>{t(isDelete ? 'manage.deleteAccountText' : 'manage.passwordText')}</p>
      {!isDelete && <PasswordField value={password} onChange={setPassword} />}
      <div className="rule-actions">
        <button type="submit" className={isDelete ? 'button button-danger' : 'button button-primary'} disabled={isBusy}>
          {isBusy ? t('common.saving') : t(isDelete ? 'common.delete' : 'manage.save')}
        </button>
        <button type="button" className="button" onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </form>
  )
}
