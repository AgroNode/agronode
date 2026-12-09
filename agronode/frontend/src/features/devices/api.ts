import { httpClient } from '../../api/httpClient'
import type { DeviceSensor, DeviceSummary } from '../../types/telemetry'

export async function fetchDevices(): Promise<DeviceSummary[]> {
  const { data } = await httpClient.get<DeviceSummary[]>('/api/devices')
  return data
}

export async function fetchSensorsByDeviceId(deviceId: string): Promise<DeviceSensor[]> {
  const { data } = await httpClient.get<DeviceSensor[]>(`/api/devices/${deviceId}/sensors`)
  return data
}

export type StreamControlAction = 'pause' | 'resume'

export interface StreamControlResponse {
  deviceId: string
  sensorId: string
  action: StreamControlAction
  streaming: boolean
}

export async function sendDeviceStreamControl(
  deviceId: string,
  action: StreamControlAction,
  sensorId?: string,
): Promise<StreamControlResponse> {
  const { data } = await httpClient.post<StreamControlResponse>(
    `/api/devices/${deviceId}/stream-control`,
    { action, sensorId },
  )
  return data
}
