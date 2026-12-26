import { useEffect, useId, useRef, type ReactNode } from 'react'

type Props = {
  title: string
  closeLabel: string
  onClose: () => void
  children: ReactNode
}

/** Native modal dialog: the browser traps focus, closes on Escape and restores focus. */
export function Dialog({ title, closeLabel, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <div className="dialog-body">
        <div className="dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="button" onClick={onClose}>{closeLabel}</button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
