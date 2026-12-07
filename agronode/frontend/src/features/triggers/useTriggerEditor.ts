import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { FuzzyTrigger } from '../../entities/trigger/fuzzy'
import { translate } from '../../i18n'
import type { TriggerListItem } from '../../types/telemetry'
import {
  deleteSensorTriggerByDeviceId,
  fetchSensorTriggerByDeviceId,
  fetchTriggersByDeviceId,
  saveSensorTriggerByDeviceId,
} from './api'
import { validateFuzzyConfig } from './fuzzyValidation'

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
  const [showFuzzyEditor, setShowFuzzyEditor] = useState(false)
  const [savedFuzzyConfig, setSavedFuzzyConfig] = useState<FuzzyTrigger | null>(null)
  const [fuzzyConfigLoadedFor, setFuzzyConfigLoadedFor] = useState('')
  const [isFuzzyValid, setIsFuzzyValid] = useState(true)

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

  useEffect(() => {
    let active = true
    if (!showFuzzyEditor || !deviceId || !activeTriggerSensor) return
    const configKey = `${deviceId}:${activeTriggerSensor}`
    void queryClient.fetchQuery({
      queryKey: ['triggers', scope ?? null, deviceId, 'sensor', activeTriggerSensor],
      queryFn: () => fetchSensorTriggerByDeviceId(deviceId, activeTriggerSensor),
    }).then((trigger) => {
      if (active) {
        setSavedFuzzyConfig(trigger?.fuzzyConfig ?? null)
        setFuzzyConfigLoadedFor(configKey)
      }
    }).catch(() => {
      if (active) {
        setSavedFuzzyConfig(null)
        setFuzzyConfigLoadedFor('')
        setTriggerError(translate('trigger.err.loadValues'))
      }
    })
    return () => { active = false }
  }, [queryClient, scope, showFuzzyEditor, deviceId, activeTriggerSensor])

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
    const min = minThresholdInput.trim() === '' ? undefined : Number(minThresholdInput)
    const max = maxThresholdInput.trim() === '' ? undefined : Number(maxThresholdInput)
    if (min === undefined && max === undefined) {
      setTriggerError(translate('trigger.err.needThreshold'))
      setTriggerMessage('')
      return
    }
    if ((min !== undefined && Number.isNaN(min)) || (max !== undefined && Number.isNaN(max))) {
      setTriggerError(translate('trigger.err.invalidNumbers'))
      setTriggerMessage('')
      return
    }
    if (savedFuzzyConfig) {
      const result = validateFuzzyConfig(savedFuzzyConfig)
      if (result.errors.length > 0) {
        setTriggerError(translate('trigger.err.invalidFuzzyDetail', { detail: result.errors[0] }))
        setTriggerMessage('')
        return
      }
    }
    setIsSavingTrigger(true)
    setTriggerError('')
    setTriggerMessage('')
    try {
      const saved = await saveSensorTriggerByDeviceId(deviceId, sensorId, {
        min, max,
        targetDeviceId: targetTriggerDeviceId.trim() || deviceId,
        fuzzyConfig: savedFuzzyConfig ?? undefined,
      })
      if (requestDeviceGeneration !== deviceGeneration.current) return
      if (requestSensorGeneration === sensorGeneration.current) {
        setMinThresholdInput(saved.min !== undefined ? String(saved.min) : '')
        setMaxThresholdInput(saved.max !== undefined ? String(saved.max) : '')
        setTargetTriggerDeviceId(saved.targetDeviceId ?? deviceId)
        setTriggerMessage(savedFuzzyConfig ? translate('trigger.msg.savedFuzzy') : translate('trigger.msg.saved'))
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
    setTriggerMessage(translate('trigger.msg.loaded'))
  }

  async function handleDeleteTrigger(sensorId: string) {
    if (!deviceId) return
    const requestDeviceGeneration = deviceGeneration.current
    const requestSensorGeneration = sensorGeneration.current
    setDeletingSensor(sensorId)
    setTriggerError('')
    setTriggerMessage('')
    try {
      await deleteSensorTriggerByDeviceId(deviceId, sensorId)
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
    showFuzzyEditor, setShowFuzzyEditor, savedFuzzyConfig, setSavedFuzzyConfig,
    fuzzyConfigLoadedFor, setFuzzyConfigLoadedFor, isFuzzyValid, setIsFuzzyValid,
    handleSaveTrigger, handleEditTrigger, handleDeleteTrigger,
  }
}
