import { useState, type FormEvent } from 'react'
import { Dialog } from '../../components/Dialog'
import { useI18n } from '../../i18n'
import type { Farm } from '../../types/location'
import { createLocation, deleteLocation, renameLocation, type LocationLevel, type ManagedOrganization } from './api'
import { useAction } from './useAction'

type Props = { organization: ManagedOrganization; farms: Farm[]; onChanged: () => void; onClose: () => void }
type LocationNode = { level: LocationLevel; id: number; name: string; children: LocationNode[] }
/** `level` is what is added, renamed or deleted; `at` is the row under which the form opens. */
type Edit = { kind: 'add' | 'rename' | 'delete'; level: LocationLevel; id: number; name: string; at: string }

const CHILD = { farm: 'field', field: 'zone' } as const
const ADD_LABEL = { farm: 'manage.addFarm', field: 'manage.addField', zone: 'manage.addZone' } as const

function toNodes(farms: Farm[]): LocationNode[] {
  return farms.map((farm) => ({
    level: 'farm', id: farm.id, name: farm.name,
    children: farm.fields.map((field) => ({
      level: 'field', id: field.id, name: field.name,
      children: field.zones.map((zone) => ({ level: 'zone', id: zone.id, name: zone.name, children: [] })),
    })),
  }))
}

export function LocationsDialog({ organization, farms, onChanged, onClose }: Props) {
  const { t } = useI18n()
  const [edit, setEdit] = useState<Edit | null>(null)

  const form = (at: string) => edit?.at === at && (
    <EditForm key={`${edit.kind}:${edit.at}`} edit={edit} onDone={() => { setEdit(null); onChanged() }} onCancel={() => setEdit(null)} />
  )

  const renderNodes = (nodes: LocationNode[]) => (
    <ul className="location-tree">
      {nodes.map(({ level, id, name, children }) => {
        const at = `${level}:${id}`
        const child = level === 'zone' ? null : CHILD[level]
        return (
          <li key={at}>
            <div className="location-row">
              <span>{name}</span>
              <span className="cell-links">
                {child && <button type="button" className="link" aria-label={`${t(ADD_LABEL[child])}, ${name}`} onClick={() => setEdit({ kind: 'add', level: child, id, name: '', at })}>{t(ADD_LABEL[child])}</button>}
                <button type="button" className="link" aria-label={`${t('manage.rename')}, ${name}`} onClick={() => setEdit({ kind: 'rename', level, id, name, at })}>{t('manage.rename')}</button>
                <button type="button" className="link link-danger" aria-label={`${t('common.delete')}, ${name}`} onClick={() => setEdit({ kind: 'delete', level, id, name, at })}>{t('common.delete')}</button>
              </span>
            </div>
            {form(at)}
            {children.length > 0 && renderNodes(children)}
          </li>
        )
      })}
    </ul>
  )

  return (
    <Dialog title={t('manage.locationsTitle', { name: organization.name })} closeLabel={t('common.close')} onClose={onClose}>
      <p className="muted">{t('manage.locationsText')}</p>
      {renderNodes(toNodes(farms))}
      {form('new') || (
        <button type="button" className="button align-start" onClick={() => setEdit({ kind: 'add', level: 'farm', id: organization.id, name: '', at: 'new' })}>{t('manage.addFarm')}</button>
      )}
    </Dialog>
  )
}

function EditForm({ edit, onDone, onCancel }: { edit: Edit; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [name, setName] = useState(edit.name)
  const { isBusy, error, run } = useAction()
  const isDelete = edit.kind === 'delete'

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const { kind, level, id } = edit
    const done = await run(
      () => (kind === 'add' ? createLocation(level, id, name) : kind === 'rename' ? renameLocation(level, id, name) : deleteLocation(level, id)),
      isDelete ? 'manage.locationNotEmpty' : 'manage.locationNameTaken',
    )
    if (done) onDone()
  }

  return (
    <form className="manage-form location-form" onSubmit={(event) => { void handleSubmit(event) }}>
      {isDelete ? <p>{t('manage.deleteLocation', { name: edit.name })}</p> : (
        <label className="field">
          {edit.kind === 'add' ? t(ADD_LABEL[edit.level]) : t('manage.renameTitle', { name: edit.name })}
          <input className="control" autoFocus required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
      )}
      <button type="submit" className={isDelete ? 'button button-danger' : 'button button-primary'} disabled={isBusy || (!isDelete && !name.trim())}>
        {isBusy ? t('common.saving') : t(isDelete ? 'common.delete' : edit.kind === 'add' ? 'manage.add' : 'manage.save')}
      </button>
      <button type="button" className="button" onClick={onCancel}>{t('common.cancel')}</button>
      {error && <p role="alert" className="error-text">{error}</p>}
    </form>
  )
}
