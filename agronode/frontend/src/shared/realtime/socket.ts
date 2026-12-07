export type SocketStatus = 'connecting' | 'connected' | 'disconnected'

interface SocketOptions {
  url: () => string
  onMessage: (message: unknown) => void
  onStatusChange?: (status: SocketStatus) => void
  onError?: () => void
}

export function createReconnectableSocket(options: SocketOptions) {
  let socket: WebSocket | null = null
  let reconnectTimer: number | null = null
  let closed = false

  function connect() {
    if (closed) return

    options.onStatusChange?.('connecting')
    socket = new WebSocket(options.url())
    socket.onopen = () => {
      if (!closed) options.onStatusChange?.('connected')
    }
    socket.onmessage = (event: MessageEvent<unknown>) => {
      if (closed) return
      let message: unknown
      try {
        if (typeof event.data !== 'string') throw new Error('Expected a text message')
        message = JSON.parse(event.data) as unknown
      } catch {
        console.warn('Invalid WebSocket message')
        options.onError?.()
        return
      }
      options.onMessage(message)
    }
    socket.onerror = () => {
      if (closed) return
      options.onStatusChange?.('disconnected')
      options.onError?.()
    }
    socket.onclose = () => {
      if (closed) return
      options.onStatusChange?.('disconnected')
      reconnectTimer = window.setTimeout(connect, 3000)
    }
  }

  connect()

  return {
    send(message: string): boolean {
      if (!socket || socket.readyState !== WebSocket.OPEN) return false
      socket.send(message)
      return true
    },
    disconnect() {
      closed = true
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) {
        socket.close()
      }
    },
  }
}
