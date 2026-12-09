import axios from 'axios'
import { httpClient } from '../../api/httpClient'
import type { EvaluationResult, FuzzyTrigger } from '../../entities/trigger/fuzzy'
import type { SensorTrigger, TriggerListResponse } from '../../types/telemetry'

export async function fetchSensorTriggerByDeviceId(
  deviceId: string,
  sensorId: string,
): Promise<SensorTrigger | null> {
  try {
    const { data } = await httpClient.get<SensorTrigger>(
      `/api/triggers/${deviceId}/${encodeURIComponent(sensorId)}`,
    )
    return data
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) return null
    throw error
  }
}

export async function saveSensorTriggerByDeviceId(
  deviceId: string,
  sensorId: string,
  payload: { min?: number; max?: number; targetDeviceId?: string; fuzzyConfig?: FuzzyTrigger },
): Promise<SensorTrigger> {
  const { data } = await httpClient.put<SensorTrigger>(
    `/api/triggers/${deviceId}/${encodeURIComponent(sensorId)}`,
    payload,
  )
  return data
}

export async function fetchTriggersByDeviceId(deviceId: string): Promise<TriggerListResponse> {
  const { data } = await httpClient.get<TriggerListResponse>(`/api/triggers/${deviceId}`)
  return data
}

export async function deleteSensorTriggerByDeviceId(deviceId: string, sensorId: string): Promise<void> {
  await httpClient.delete(`/api/triggers/${deviceId}/${encodeURIComponent(sensorId)}`)
}

export async function evaluateFuzzyTrigger(
  deviceId: string,
  sensorId: string,
  payload: { inputs?: Record<string, number>; trigger: FuzzyTrigger },
): Promise<EvaluationResult> {
  const { data } = await httpClient.post<EvaluationResult>(
    `/api/triggers/${deviceId}/${encodeURIComponent(sensorId)}/evaluate`,
    payload,
  )
  return data
}

export async function evaluateSavedTrigger(
  deviceId: string,
  sensorId: string,
  inputs?: Record<string, number>,
): Promise<EvaluationResult> {
  const { data } = await httpClient.post<EvaluationResult>(
    `/api/triggers/${deviceId}/${encodeURIComponent(sensorId)}/evaluate-saved`,
    { inputs: inputs ?? {} },
  )
  return data
}
