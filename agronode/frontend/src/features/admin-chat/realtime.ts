import { getSessionToken } from '../auth/session'
import { createReconnectableSocket, type SocketStatus } from '../../shared/realtime/socket'
import { resolveWebSocketUrl } from '../../shared/realtime/url'

export type AdminChatMessage = {
  id: string
  sender: string
  text: string
  sentAt: string
}

export type AdminChatConnection = {
  sendMessage: (text: string) => boolean
  disconnect: () => void
}

function isAdminChatMessage(value: unknown): value is AdminChatMessage {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  return 'id' in value && typeof value.id === 'string' &&
    'sender' in value && typeof value.sender === 'string' &&
    'text' in value && typeof value.text === 'string' &&
    'sentAt' in value && typeof value.sentAt === 'string'
}

export function createAdminChatSocket(
  onMessage: (message: AdminChatMessage) => void,
  onStatusChange?: (status: SocketStatus) => void,
): AdminChatConnection {
  const connection = createReconnectableSocket({
    url: () => resolveWebSocketUrl('/ws/admin/chat', getSessionToken()),
    onStatusChange,
    onMessage: (message) => {
      if (!isAdminChatMessage(message)) {
        console.warn('Invalid admin chat WebSocket event')
        return
      }
      onMessage(message)
    },
  })
  return {
    sendMessage: (text) => connection.send(JSON.stringify({ text })),
    disconnect: connection.disconnect,
  }
}
