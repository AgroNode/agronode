import type { DeviceMeta, DeviceStatusEvent, TelemetryReading } from '../../types/telemetry'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function isOptionalNumber(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value))
}

function isDeviceMeta(value: unknown): value is DeviceMeta {
  return isRecord(value) && isOptionalString(value.fw) && isOptionalString(value.ip) &&
    isOptionalNumber(value.rssi) && isOptionalNumber(value.uptime)
}

export function isTelemetryReading(value: unknown): value is TelemetryReading {
  return isRecord(value) &&
    typeof value.deviceId === 'string' &&
    typeof value.createdAt === 'string' &&
    isOptionalString(value.sensorId) &&
    (value.temperature === null || isOptionalNumber(value.temperature)) &&
    (value.humidity === null || isOptionalNumber(value.humidity)) &&
    (value.sensors === undefined ||
      (isRecord(value.sensors) && Object.values(value.sensors).every(
        (sensor) => typeof sensor === 'number' && Number.isFinite(sensor),
      ))) &&
    (value.meta === undefined || isDeviceMeta(value.meta))
}

export function isDeviceStatusEvent(value: unknown): value is DeviceStatusEvent {
  return isRecord(value) && typeof value.deviceId === 'string' &&
    typeof value.newStatus === 'string' && typeof value.oldStatus === 'string' &&
    typeof value.eventType === 'string' && typeof value.timestamp === 'string'
}
