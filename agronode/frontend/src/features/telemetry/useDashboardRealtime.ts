import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { translate } from '../../i18n'
import type { DeviceSensor, TelemetryReading, TriggerListItem } from '../../types/telemetry'
import { mergeLiveReadings } from './readings'
import { createDeviceStatusSocket, createTelemetrySocket } from './realtime'
import { getTriggerTransitions, type TriggerActivationState, type TriggerEvent } from './triggerTransitions'

type Options = {
  scope: number | undefined
  selectedDeviceId: string
  selectedTelemetrySensor: string
  mode: 'live' | 'history'
  sensors: DeviceSensor[]
  triggers: Record<string, TriggerListItem>
  mergeSnapshot: (readings: TelemetryReading[]) => void
  setLiveData: Dispatch<SetStateAction<TelemetryReading[]>>
  setLatestReading: Dispatch<SetStateAction<TelemetryReading | null>>
  setStatuses: Dispatch<SetStateAction<Record<string, string>>>
  setSelectedDevice: Dispatch<SetStateAction<string>>
  setError: Dispatch<SetStateAction<string>>
}

export function useDashboardRealtime(options: Options) {
  const { scope, setLiveData, setLatestReading, setStatuses, setSelectedDevice, setError, mergeSnapshot } = options
  const current = useRef(options)
  const activationState = useRef<TriggerActivationState>({})
  const [queue, setQueue] = useState<TelemetryReading[]>([])
  const [activeTriggerEvent, setActiveTriggerEvent] = useState<TriggerEvent | null>(null)
  const [triggerEvents, setTriggerEvents] = useState<TriggerEvent[]>([])
  const [toastTriggerEvent, setToastTriggerEvent] = useState<TriggerEvent | null>(null)

  useEffect(() => {
    current.current = options
  }, [options])

  const resetEvents = useCallback(() => {
    activationState.current = {}
    setActiveTriggerEvent(null)
    setTriggerEvents([])
    setToastTriggerEvent(null)
  }, [])

  const reset = useCallback(() => {
    setQueue([])
    resetEvents()
  }, [resetEvents])

  useEffect(() => {
    if (queue.length === 0) return
    const timeout = window.setTimeout(() => {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
      setLiveData((previous) => mergeLiveReadings(previous, queue, oneHourAgo))
      setQueue([])
    }, 500)
    return () => window.clearTimeout(timeout)
  }, [queue, setLiveData])

  useEffect(() => {
    if (!toastTriggerEvent) return
    const timeout = window.setTimeout(() => setToastTriggerEvent(null), 5000)
    return () => window.clearTimeout(timeout)
  }, [toastTriggerEvent])

  useEffect(() => {
    let active = true
    const onError = () => {
      if (active) setError(translate('dash.realtimeLost'))
    }
    const disconnectTelemetry = createTelemetrySocket(scope, (reading) => {
      if (!active) return
      const { selectedDeviceId, selectedTelemetrySensor, mode, sensors, triggers } = current.current
      setError('')
      setLatestReading((previous) => reading.deviceId === selectedDeviceId ? reading : previous)
      setStatuses((previous) => ({ ...previous, [reading.deviceId]: 'online' }))
      setSelectedDevice((previous) => previous || reading.deviceId)
      mergeSnapshot([reading])

      if (mode === 'live') {
        const sensorIds = new Set(sensors.map((sensor) => sensor.sensorId.trim()).filter(Boolean))
        const isSelectedDevice = selectedDeviceId.length > 0 && reading.deviceId === selectedDeviceId
        if (isSelectedDevice && sensorIds.size > 0 && (!reading.sensorId || !sensorIds.has(reading.sensorId))) return
        if (isSelectedDevice && selectedTelemetrySensor !== 'all' && selectedTelemetrySensor !== reading.sensorId) return
        setQueue((previous) => [...previous, reading])
      }

      if (reading.deviceId !== selectedDeviceId) return
      const events = getTriggerTransitions(reading, triggers, activationState.current)
      if (events.length === 0) return
      setTriggerEvents((previous) => [...events, ...previous].slice(0, 12))
      const activation = events.find((event) => event.type === 'activation')
      if (activation) {
        setActiveTriggerEvent(activation)
        setToastTriggerEvent(activation)
      } else if (events.some((event) => event.type === 'recovery')) {
        setActiveTriggerEvent(null)
      }
    }, onError)
    const disconnectStatus = createDeviceStatusSocket(scope, (event) => {
      if (!active) return
      setStatuses((previous) => ({ ...previous, [event.deviceId]: event.newStatus }))
      setSelectedDevice((previous) => previous || event.deviceId)
    }, onError)
    return () => {
      active = false
      disconnectTelemetry()
      disconnectStatus()
    }
  }, [scope, setLiveData, setLatestReading, setStatuses, setSelectedDevice, setError, mergeSnapshot])

  return { activeTriggerEvent, triggerEvents, toastTriggerEvent, resetEvents, reset }
}
