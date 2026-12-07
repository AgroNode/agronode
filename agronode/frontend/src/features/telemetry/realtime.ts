import type { DeviceStatusEvent, TelemetryReading } from '../../types/telemetry'
import { getSessionToken } from '../auth/session'
import { createReconnectableSocket } from '../../shared/realtime/socket'
import { resolveWebSocketUrl } from '../../shared/realtime/url'
import { isDeviceStatusEvent, isTelemetryReading } from './events'

function createSocket<T>(
  path: string,
  organizationId: number | undefined,
  isMessage: (value: unknown) => value is T,
  onMessage: (message: T) => void,
  onError?: () => void,
): () => void {
  const connection = createReconnectableSocket({
    url: () => resolveWebSocketUrl(path, getSessionToken(), organizationId),
    onError,
    onMessage: (message) => {
      if (!isMessage(message)) {
        console.warn(`Invalid WebSocket event received from ${path}`)
        onError?.()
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
  onError?: () => void,
): () => void {
  return createSocket('/ws/telemetry', organizationId, isTelemetryReading, onMessage, onError)
}

export function createDeviceStatusSocket(
  organizationId: number | undefined,
  onMessage: (event: DeviceStatusEvent) => void,
  onError?: () => void,
): () => void {
  return createSocket('/ws/devices', organizationId, isDeviceStatusEvent, onMessage, onError)
}
