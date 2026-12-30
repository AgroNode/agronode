import { Dialog } from '../../components/Dialog'
import { useI18n, type TranslationKey } from '../../i18n'
import { useAction } from './useAction'

type Props = {
  title: string
  text: string
  confirmLabel: string
  isDanger?: boolean
  conflict?: TranslationKey
  onConfirm: () => Promise<void>
  onDone: () => void
  onClose: () => void
}

/** Stays open with the error when the change fails. */
export function ConfirmDialog({ title, text, confirmLabel, isDanger, conflict, onConfirm, onDone, onClose }: Props) {
  const { t } = useI18n()
  const { isBusy, error, run } = useAction()
  return (
    <Dialog title={title} closeLabel={t('common.cancel')} onClose={onClose}>
      <p>{text}</p>
      {error && <p role="alert" className="error-text">{error}</p>}
      <button
        type="button"
        className={isDanger ? 'button button-danger' : 'button button-primary align-start'}
        disabled={isBusy}
        onClick={() => { void run(onConfirm, conflict).then((done) => { if (done) onDone() }) }}
      >
        {isBusy ? t('common.saving') : confirmLabel}
      </button>
    </Dialog>
  )
}
