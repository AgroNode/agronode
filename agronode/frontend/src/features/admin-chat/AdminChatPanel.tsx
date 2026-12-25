import { useEffect, useRef, useState, type FormEvent } from 'react'

import { createAdminChatSocket, type AdminChatMessage } from './realtime'
import { getLocaleTag, useI18n } from '../../i18n'

function formatTime(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    return value
  }

  return parsed.toLocaleTimeString(getLocaleTag(), { hour: '2-digit', minute: '2-digit' })
}

const ASSISTANT = 'AgroNode Assistant'

export function AdminChatPanel({ userEmail }: { userEmail: string | undefined }) {
  const { t } = useI18n()
  const [messages, setMessages] = useState<AdminChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting')
  const [sendError, setSendError] = useState(false)
  const connectionRef = useRef<ReturnType<typeof createAdminChatSocket> | null>(null)

  useEffect(() => {
    const socketConnection = createAdminChatSocket(
      (message) => {
        setMessages((previous) => [...previous.slice(-149), message])
      },
      (nextStatus) => {
        setStatus(nextStatus)
      },
    )

    connectionRef.current = socketConnection

    return () => {
      socketConnection.disconnect()
      connectionRef.current = null
    }
  }, [])

  const statusLabel = {
    connected: t('chat.connected'), disconnected: t('chat.disconnected'), connecting: t('chat.connecting'),
  }[status]
  const isUnsent = sendError || (status === 'disconnected' && draft.trim() !== '')

  const handleSend = (event: FormEvent) => {
    event.preventDefault()

    const text = draft.trim()
    if (!text) {
      return
    }

    if (!connectionRef.current || !connectionRef.current.sendMessage(text)) {
      setSendError(true)
      return
    }

    setDraft('')
    setSendError(false)
  }

  return (
    <section className="chat" aria-label={t('chat.title')}>
      <div className="chat-header">
        <h2>{t('chat.title')}</h2>
        <span role="status" className={`chat-${status}`}>{statusLabel}</span>
      </div>

      <div className="chat-messages" role="log" aria-live="polite">
        {messages.length === 0 && <p className="hint">{t('chat.empty')}</p>}
        {messages.map((message) => {
          const isOwn = message.sender === userEmail
          return (
            <article key={message.id} className={isOwn ? 'chat-message chat-own' : 'chat-message'}>
              <header>
                <strong className={message.sender === ASSISTANT ? 'chat-assistant' : ''}>{isOwn ? t('chat.you') : message.sender}</strong>
                <time dateTime={message.sentAt}>{formatTime(message.sentAt)}</time>
              </header>
              <p>{message.text}</p>
            </article>
          )
        })}
      </div>

      <form className="chat-form" onSubmit={handleSend}>
        <input
          className="control"
          aria-label={t('chat.message')}
          value={draft}
          onChange={(event) => { setDraft(event.target.value); setSendError(false) }}
          placeholder={t('chat.placeholder')}
          maxLength={1000}
        />
        <button type="submit" className="button button-primary" disabled={status !== 'connected' || draft.trim().length === 0}>
          {t('common.send')}
        </button>
      </form>
      {isUnsent && <p role="alert" className="error-text">{t('chat.notSent')}</p>}
    </section>
  )
}
