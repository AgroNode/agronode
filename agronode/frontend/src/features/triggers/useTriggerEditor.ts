import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { FuzzyTrigger } from '../../entities/trigger/fuzzy'
import { translate } from '../../i18n'
import type { TriggerListItem } from '../../types/telemetry'
import {
  deleteSensorTriggerByDeviceId,
  fetchSensorTriggerByDeviceId,
  fetchTriggersByDeviceId,
  saveFuzzyConfigByDeviceId,
  saveSensorTriggerByDeviceId,
} from './api'

export function useTriggerEditor(deviceId: string, sensors: string[], scope: number | undefined) {
  const queryClient = useQueryClient()
  const deviceGeneration = useRef(0)
  const sensorGeneration = useRef(0)
  const [selectedTriggerSensor, setSelectedTriggerSensor] = useState('temperature')
  const [targetTriggerDeviceId, setTargetTriggerDeviceId] = useState('')
  const [minThresholdInput, setMinThresholdInput] = useState('')
  const [maxThresholdInput, setMaxThresholdInput] = useState('')
  const [triggerMessage, setTriggerMessage] = useState('')
  const [triggerError, setTriggerError] = useState('')
  const [isSavingTrigger, setIsSavingTrigger] = useState(false)
  const [deviceTriggers, setDeviceTriggers] = useState<TriggerListItem[]>([])
  const [isLoadingTriggers, setIsLoadingTriggers] = useState(false)
  const [deletingSensor, setDeletingSensor] = useState('')
  // Sensors with fuzzy rules may be saved without limits. The backend keeps the rules when only limits are sent.
  const sensorsWithRules = useRef(new Set<string>())
  // Limits and fuzzy rules are stored together, so changes run one at a time and an older one cannot finish last.
  const lastChange = useRef<Promise<unknown>>(Promise.resolve())
  function enqueue<T>(change: () => Promise<T>): Promise<T> {
    const result = lastChange.current.then(change)
    lastChange.current = result.catch(() => undefined)
    return result
  }

  const activeTriggerSensor = useMemo(() => {
    if (sensors.length === 0) return 'temperature'
    return sensors.includes(selectedTriggerSensor) ? selectedTriggerSensor : sensors[0]
  }, [sensors, selectedTriggerSensor])

  useEffect(() => () => { deviceGeneration.current += 1 }, [deviceId, scope])
  useEffect(() => () => { sensorGeneration.current += 1 }, [deviceId, scope, activeTriggerSensor])

  useEffect(() => {
    let active = true
    async function load() {
      setIsSavingTrigger(false)
      setDeletingSensor('')
      if (!deviceId || !activeTriggerSensor) {
        setMinThresholdInput('')
        setMaxThresholdInput('')
        setTargetTriggerDeviceId(deviceId)
        setTriggerError('')
        setTriggerMessage('')
        return
      }
      setTriggerError('')
      setTriggerMessage('')
      try {
        const trigger = await queryClient.fetchQuery({
          queryKey: ['triggers', scope ?? null, deviceId, 'sensor', activeTriggerSensor],
          queryFn: () => fetchSensorTriggerByDeviceId(deviceId, activeTriggerSensor),
        })
        if (!active) return
        sensorsWithRules.current[trigger?.fuzzyConfig ? 'add' : 'delete'](`${deviceId}:${activeTriggerSensor}`)
        setMinThresholdInput(trigger?.min !== undefined ? String(trigger.min) : '')
        setMaxThresholdInput(trigger?.max !== undefined ? String(trigger.max) : '')
        setTargetTriggerDeviceId(trigger?.targetDeviceId ?? deviceId)
      } catch {
        if (active) setTriggerError(translate('trigger.err.loadValues'))
      }
    }
    void load()
    return () => { active = false }
  }, [queryClient, scope, deviceId, activeTriggerSensor])

  useEffect(() => {
    let active = true
    async function load() {
      if (!deviceId) {
        setDeviceTriggers([])
        return
      }
      setIsLoadingTriggers(true)
      try {
        const response = await queryClient.fetchQuery({
          queryKey: ['triggers', scope ?? null, deviceId, 'list'],
          queryFn: () => fetchTriggersByDeviceId(deviceId),
        })
        if (!active) return
        setDeviceTriggers([...response.triggers].sort((a, b) => a.sensorId.localeCompare(b.sensorId)))
        setTargetTriggerDeviceId((previous) => previous || deviceId)
      } catch {
        if (active) setTriggerError(translate('trigger.err.loadList'))
      } finally {
        if (active) setIsLoadingTriggers(false)
      }
    }
    void load()
    return () => { active = false }
  }, [queryClient, scope, deviceId])

  async function refreshDeviceTriggers(requestGeneration: number) {
    await queryClient.invalidateQueries({ queryKey: ['triggers', scope ?? null, deviceId] })
    if (requestGeneration !== deviceGeneration.current) return
    const response = await queryClient.fetchQuery({
      queryKey: ['triggers', scope ?? null, deviceId, 'list'],
      queryFn: () => fetchTriggersByDeviceId(deviceId),
    })
    if (requestGeneration === deviceGeneration.current) {
      setDeviceTriggers([...response.triggers].sort((a, b) => a.sensorId.localeCompare(b.sensorId)))
    }
  }

  async function handleSaveTrigger(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const requestDeviceGeneration = deviceGeneration.current
    const requestSensorGeneration = sensorGeneration.current
    const sensorId = activeTriggerSensor
    if (!deviceId || !activeTriggerSensor) {
      setTriggerError(translate(!deviceId ? 'trigger.err.selectDevice' : 'trigger.err.selectSensor'))
      setTriggerMessage('')
      return
    }
    // An unfinished number such as "-" reads as an empty field, which would clear the stored limit.
    const hasUnfinishedNumber = [...event.currentTarget.elements].some((field) =>
      field instanceof HTMLInputElement && field.validity.badInput)
    const min = minThresholdInput.trim() === '' ? undefined : Number(minThresholdInput)
    const max = maxThresholdInput.trim() === '' ? undefined : Number(maxThresholdInput)
    if (hasUnfinishedNumber || (min !== undefined && Number.isNaN(min)) || (max !== undefined && Number.isNaN(max))) {
      setTriggerError(translate('trigger.err.invalidNumbers'))
      setTriggerMessage('')
      return
    }
    if (min === undefined && max === undefined && !sensorsWithRules.current.has(`${deviceId}:${sensorId}`)) {
      setTriggerError(translate('trigger.err.needThreshold'))
      setTriggerMessage('')
      return
    }
    if (min !== undefined && max !== undefined && min >= max) {
      setTriggerError(translate('trigger.err.order'))
      setTriggerMessage('')
      return
    }
    setIsSavingTrigger(true)
    setTriggerError('')
    setTriggerMessage('')
    try {
      const saved = await enqueue(() => saveSensorTriggerByDeviceId(deviceId, sensorId, {
        min, max,
        targetDeviceId: targetTriggerDeviceId.trim() || deviceId,
      }))
      if (requestDeviceGeneration !== deviceGeneration.current) return
      if (requestSensorGeneration === sensorGeneration.current) {
        setMinThresholdInput(saved.min !== undefined ? String(saved.min) : '')
        setMaxThresholdInput(saved.max !== undefined ? String(saved.max) : '')
        setTargetTriggerDeviceId(saved.targetDeviceId ?? deviceId)
        setTriggerMessage(translate('trigger.msg.saved'))
      }
      await refreshDeviceTriggers(requestDeviceGeneration)
    } catch {
      if (requestSensorGeneration === sensorGeneration.current) setTriggerError(translate('trigger.err.save'))
    } finally {
      if (requestSensorGeneration === sensorGeneration.current) setIsSavingTrigger(false)
    }
  }

  function handleEditTrigger(trigger: TriggerListItem) {
    setSelectedTriggerSensor(trigger.sensorId)
    setMinThresholdInput(trigger.min !== undefined ? String(trigger.min) : '')
    setMaxThresholdInput(trigger.max !== undefined ? String(trigger.max) : '')
    setTargetTriggerDeviceId(trigger.targetDeviceId ?? deviceId)
    setTriggerError('')
    setTriggerMessage('')
  }

  /** Saves fuzzy rules without touching the stored limits and target. A new rule gets the target chosen in the form. */
  async function saveFuzzyConfig(sensorId: string, fuzzyConfig: FuzzyTrigger) {
    const requestGeneration = deviceGeneration.current
    await enqueue(async () => {
      await saveFuzzyConfigByDeviceId(deviceId, sensorId, {
        fuzzyConfig,
        newTriggerTarget: targetTriggerDeviceId || deviceId,
      })
      sensorsWithRules.current.add(`${deviceId}:${sensorId}`)
    })
    // The rules are stored; a failed list refresh must not be reported as a failed save.
    await refreshDeviceTriggers(requestGeneration).catch(() => console.warn('Failed to refresh triggers'))
  }

  async function handleDeleteTrigger(sensorId: string) {
    if (!deviceId) return
    const requestDeviceGeneration = deviceGeneration.current
    const requestSensorGeneration = sensorGeneration.current
    setDeletingSensor(sensorId)
    setTriggerError('')
    setTriggerMessage('')
    try {
      await enqueue(async () => {
        await deleteSensorTriggerByDeviceId(deviceId, sensorId)
        sensorsWithRules.current.delete(`${deviceId}:${sensorId}`)
      })
      if (requestDeviceGeneration !== deviceGeneration.current) return
      await refreshDeviceTriggers(requestDeviceGeneration)
      if (requestSensorGeneration === sensorGeneration.current) {
        if (activeTriggerSensor === sensorId) {
          setMinThresholdInput('')
          setMaxThresholdInput('')
        }
        setTriggerMessage(translate('trigger.msg.deleted'))
      }
    } catch {
      if (requestSensorGeneration === sensorGeneration.current) setTriggerError(translate('trigger.err.delete'))
    } finally {
      if (requestSensorGeneration === sensorGeneration.current) setDeletingSensor('')
    }
  }

  return {
    activeTriggerSensor, setSelectedTriggerSensor, targetTriggerDeviceId, setTargetTriggerDeviceId,
    minThresholdInput, setMinThresholdInput, maxThresholdInput, setMaxThresholdInput,
    triggerMessage, triggerError, isSavingTrigger, deviceTriggers, isLoadingTriggers, deletingSensor,
    saveFuzzyConfig,
    handleSaveTrigger, handleEditTrigger, handleDeleteTrigger,
  }
}
