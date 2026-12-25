import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { DeviceSensor, TelemetryReading, TriggerListItem } from '../../types/telemetry'
import { mergeLiveReadings, type SensorSnapshot } from './readings'
import { createDeviceStatusSocket, createTelemetrySocket } from './realtime'
import { getTriggerTransitions, seedTriggerState, type TriggerActivationState, type TriggerEvent } from './triggerTransitions'

type Options = {
  scope: number | undefined
  selectedDeviceId: string
  sensors: DeviceSensor[]
  triggers: Record<string, TriggerListItem>
  /** Last known values of the selected device. */
  snapshot: SensorSnapshot
  mergeSnapshot: (readings: TelemetryReading[]) => void
  setLiveData: Dispatch<SetStateAction<TelemetryReading[]>>
  setLatestReading: Dispatch<SetStateAction<TelemetryReading | null>>
  setStatuses: Dispatch<SetStateAction<Record<string, string>>>
  setSelectedDevice: Dispatch<SetStateAction<string>>
}

export function useDashboardRealtime(options: Options) {
  const { scope, setLiveData, setLatestReading, setStatuses, setSelectedDevice, mergeSnapshot } = options
  const current = useRef(options)
  const activationState = useRef<TriggerActivationState>({})
  const [queue, setQueue] = useState<TelemetryReading[]>([])
  const [telemetryLost, setTelemetryLost] = useState(false)
  const [deviceStatusLost, setDeviceStatusLost] = useState(false)
  const [triggerEvents, setTriggerEvents] = useState<TriggerEvent[]>([])
  const [toastTriggerEvent, setToastTriggerEvent] = useState<TriggerEvent | null>(null)

  useEffect(() => {
    current.current = options
  }, [options])

  const resetEvents = useCallback(() => {
    activationState.current = {}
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
    const disconnectTelemetry = createTelemetrySocket(scope, (reading) => {
      if (!active) return
      const { selectedDeviceId, sensors, triggers, snapshot } = current.current
      setLatestReading((previous) => {
        if (reading.deviceId !== selectedDeviceId) return previous
        // Not every message carries device metadata, so keep the last known one.
        const knownMeta = previous?.deviceId === reading.deviceId ? previous.meta : undefined
        return { ...reading, meta: reading.meta ?? knownMeta }
      })
      setStatuses((previous) => ({ ...previous, [reading.deviceId]: 'online' }))
      setSelectedDevice((previous) => previous || reading.deviceId)
      mergeSnapshot([reading])

      // The sensor list is loaded once, so a sensor missing from it is a new one.
      if (reading.deviceId === selectedDeviceId && sensors.length > 0 && !reading.sensorId) return
      setQueue((previous) => [...previous, reading])

      if (reading.deviceId !== selectedDeviceId) return
      const knownValues = Object.fromEntries(Object.entries(snapshot).map(([id, { value }]) => [id, value]))
      seedTriggerState(reading, triggers, activationState.current, knownValues)
      const events = getTriggerTransitions(reading, triggers, activationState.current)
      if (events.length === 0) return
      setTriggerEvents((previous) => [...events, ...previous].slice(0, 12))
      const activation = events.find((event) => event.type === 'activation')
      if (activation) {
        setToastTriggerEvent(activation)
      }
    }, (status) => {
      if (active && status !== 'connecting') setTelemetryLost(status === 'disconnected')
    })
    const disconnectStatus = createDeviceStatusSocket(scope, (event) => {
      if (!active) return
      setStatuses((previous) => ({ ...previous, [event.deviceId]: event.newStatus }))
      setSelectedDevice((previous) => previous || event.deviceId)
    }, (status) => {
      if (active && status !== 'connecting') setDeviceStatusLost(status === 'disconnected')
    })
    return () => {
      active = false
      disconnectTelemetry()
      disconnectStatus()
    }
  }, [scope, setLiveData, setLatestReading, setStatuses, setSelectedDevice, mergeSnapshot])

  return { connectionLost: telemetryLost || deviceStatusLost, telemetryLost, triggerEvents, toastTriggerEvent, resetEvents, reset }
}
