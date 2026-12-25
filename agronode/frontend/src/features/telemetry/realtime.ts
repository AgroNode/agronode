import type { DeviceStatusEvent, TelemetryReading } from '../../types/telemetry'
import { getSessionToken } from '../auth/session'
import { createReconnectableSocket, type SocketStatus } from '../../shared/realtime/socket'
import { resolveWebSocketUrl } from '../../shared/realtime/url'
import { isDeviceStatusEvent, isTelemetryReading } from './events'

function createSocket<T>(
  path: string,
  organizationId: number | undefined,
  isMessage: (value: unknown) => value is T,
  onMessage: (message: T) => void,
  onStatusChange?: (status: SocketStatus) => void,
): () => void {
  const connection = createReconnectableSocket({
    url: () => resolveWebSocketUrl(path, getSessionToken(), organizationId),
    onStatusChange,
    onMessage: (message) => {
      if (!isMessage(message)) {
        console.warn(`Invalid WebSocket event received from ${path}`)
        return
      }
      onMessage(message)
    },
  })
  return connection.disconnect
}

export function createTelemetrySocket(
  organizationId: number | undefined,
  onMessage: (reading: TelemetryReading) => void,
  onStatusChange?: (status: SocketStatus) => void,
): () => void {
  return createSocket('/ws/telemetry', organizationId, isTelemetryReading, onMessage, onStatusChange)
}

export function createDeviceStatusSocket(
  organizationId: number | undefined,
  onMessage: (event: DeviceStatusEvent) => void,
  onStatusChange?: (status: SocketStatus) => void,
): () => void {
  return createSocket('/ws/devices', organizationId, isDeviceStatusEvent, onMessage, onStatusChange)
}
