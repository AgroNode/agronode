import { useCallback, useEffect, useRef, useState } from 'react'
import { translate } from '../../i18n'
import { sendDeviceStreamControl } from './api'

export function useStreamControl(deviceId: string, sensorIds: string[], scope: number | undefined) {
  const [byDevice, setByDevice] = useState<Record<string, boolean>>({})
  const [bySensor, setBySensor] = useState<Record<string, boolean>>({})
  const [isSending, setIsSending] = useState(false)
  const [sendingSensorId, setSendingSensorId] = useState('')
  const [error, setError] = useState('')
  const selectionGeneration = useRef(0)
  const scopeGeneration = useRef(0)
  const isStreaming = deviceId ? (byDevice[deviceId] ?? true) : true

  useEffect(() => {
    selectionGeneration.current += 1
    return () => { selectionGeneration.current += 1 }
  }, [deviceId, scope])

  useEffect(() => {
    scopeGeneration.current += 1
    return () => { scopeGeneration.current += 1 }
  }, [scope])

  function isSensorStreaming(sensorId: string): boolean {
    return deviceId ? (bySensor[`${deviceId}:${sensorId}`] ?? isStreaming) : true
  }

  // Sensors can be switched one by one, so the device counts as streaming while any of them is on.
  const isAnyStreaming = sensorIds.length > 0 ? sensorIds.some(isSensorStreaming) : isStreaming

  async function toggleDevice() {
    if (!deviceId) return
    const requestSelectionGeneration = selectionGeneration.current
    const requestScopeGeneration = scopeGeneration.current
    setIsSending(true)
    setError('')
    try {
      const response = await sendDeviceStreamControl(deviceId, isAnyStreaming ? 'pause' : 'resume', 'all')
      if (requestScopeGeneration === scopeGeneration.current) {
        setByDevice((previous) => ({ ...previous, [deviceId]: response.streaming }))
        setBySensor((previous) => {
          const next = { ...previous }
          for (const sensorId of sensorIds) next[`${deviceId}:${sensorId}`] = response.streaming
          return next
        })
      }
    } catch {
      if (requestSelectionGeneration === selectionGeneration.current) setError(translate('stream.err.device'))
    } finally {
      if (requestSelectionGeneration === selectionGeneration.current) setIsSending(false)
    }
  }

  async function toggleSensor(sensorId: string) {
    if (!deviceId) return
    const requestSelectionGeneration = selectionGeneration.current
    const requestScopeGeneration = scopeGeneration.current
    setSendingSensorId(sensorId)
    setError('')
    try {
      const response = await sendDeviceStreamControl(deviceId, isSensorStreaming(sensorId) ? 'pause' : 'resume', sensorId)
      if (requestScopeGeneration === scopeGeneration.current) {
        setBySensor((previous) => ({ ...previous, [`${deviceId}:${response.sensorId}`]: response.streaming }))
      }
    } catch {
      if (requestSelectionGeneration === selectionGeneration.current) {
        setError(translate('stream.err.sensor', { sensor: sensorId }))
      }
    } finally {
      if (requestSelectionGeneration === selectionGeneration.current) setSendingSensorId('')
    }
  }

  const reset = useCallback(() => {
    selectionGeneration.current += 1
    scopeGeneration.current += 1
    setByDevice({})
    setBySensor({})
    setIsSending(false)
    setSendingSensorId('')
    setError('')
  }, [])

  function clearPending() {
    setIsSending(false)
    setSendingSensorId('')
    setError('')
  }

  return { isStreaming: isAnyStreaming, isSending, sendingSensorId, error, isSensorStreaming, toggleDevice, toggleSensor, reset, clearPending }
}
