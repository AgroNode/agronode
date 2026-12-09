import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import {
  fetchTelemetryAggregate,
  fetchTriggerEvents,
  fetchLatestTelemetryByDeviceId,
  downsampleData,
  getReadingSensorValues,
  mergeLiveReadings,
  loadDashboardTelemetry,
  DateFilter,
  DataModeSelector,
  type DateFilterPeriod,
} from '../features/telemetry'
import { DeviceMetaPanel, DeviceSelector, useStreamControl } from '../features/devices'
import {
  evaluateSavedTrigger,
  FuzzyTriggerEditor,
  useTriggerEditor,
} from '../features/triggers'
import type { EvaluationResult } from '../entities/trigger/fuzzy'
import { useOrganizations } from '../features/organizations'
import { createDeviceStatusSocket, createTelemetrySocket } from '../features/telemetry'
import { AdminChatPanel } from '../features/admin-chat'
import { SensorCard, SensorVisibilitySelector } from '../features/sensors'
import { SettingsModal } from '../components/SettingsModal'
import { getLocaleTag, translate, useI18n } from '../i18n'
import { clearSession, loadOrganizationScope, loadSession, saveOrganizationScope } from '../features/auth'
import type { TelemetryAggregate, TriggerExecutionEvent, TelemetryReading, TriggerListItem, DeviceSensor } from '../types/telemetry'

type TriggerEvent = {
  id: string
  deviceId: string
  targetDeviceId: string
  sensor: string
  type: 'activation' | 'recovery'
  limitType: 'min' | 'max'
  value: number
  threshold: number
  timestamp: string
}

const TelemetryLineChart = lazy(() =>
  import('../charts/TelemetryLineChart').then((module) => ({
    default: module.TelemetryLineChart,
  })),
)

type DashboardPageProps = {
  title?: string
}

export function DashboardPage({ title = 'AgroNode Dashboard' }: DashboardPageProps) {
  const session = useMemo(() => loadSession(), [])
  const queryClient = useQueryClient()
  const { t } = useI18n()
  const sessionRole = session?.role
  const sessionOrganizationId = session?.organizationId
  const isAdmin = sessionRole === 'admin'
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [selectedOrganizationScope, setSelectedOrganizationScope] = useState<number | null>(() =>
    session?.role === 'organization' && session.organizationId
      ? session.organizationId
      : loadOrganizationScope(),
  )
  const activeOrganizationScope = isAdmin ? selectedOrganizationScope ?? undefined : sessionOrganizationId

  const [telemetry, setTelemetry] = useState<TelemetryReading[]>([])
  const [liveData, setLiveData] = useState<TelemetryReading[]>([])
  const [liveSensorSnapshots, setLiveSensorSnapshots] = useState<Record<string, Record<string, number>>>({})
  const [deviceStatuses, setDeviceStatuses] = useState<Record<string, string>>({})
  const [deviceTypes, setDeviceTypes] = useState<Record<string, string>>({})
  const [latestDeviceReading, setLatestDeviceReading] =
    useState<TelemetryReading | null>(null)
  const [selectedDeviceId, setSelectedDeviceId] = useState('')
  const [selectedSensors, setSelectedSensors] = useState<string[]>([])
  const [deviceSensors, setDeviceSensors] = useState<DeviceSensor[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [dataMode, setDataMode] = useState<'live' | 'history'>('live')
  const [dateFilterPeriod, setDateFilterPeriod] =
    useState<DateFilterPeriod>('hour')
  const [customStartDate, setCustomStartDate] = useState<string>()
  const [customEndDate, setCustomEndDate] = useState<string>()
  const [selectedTelemetrySensor, setSelectedTelemetrySensor] = useState('all')
  const [aggregate, setAggregate] = useState<TelemetryAggregate | null>(null)
  const [executionEvents, setExecutionEvents] = useState<TriggerExecutionEvent[]>([])
  const [updateQueue, setUpdateQueue] = useState<TelemetryReading[]>([])

  // Batch websocket messages to avoid excessive UI updates.
  useEffect(() => {
    if (updateQueue.length === 0) {
      return
    }

    const timeoutId = setTimeout(() => {
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
      setLiveData((previous) => mergeLiveReadings(previous, updateQueue, oneHourAgo))

      setUpdateQueue([])
    }, 500)

    return () => clearTimeout(timeoutId)
  }, [updateQueue])

  const [activeTriggerEvent, setActiveTriggerEvent] = useState<TriggerEvent | null>(null)
  const [triggerEvents, setTriggerEvents] = useState<TriggerEvent[]>([])
  const [toastTriggerEvent, setToastTriggerEvent] = useState<TriggerEvent | null>(null)
  const [previewModal, setPreviewModal] = useState<{ open: boolean; sensorId?: string; loading: boolean; result?: EvaluationResult; error?: string }>({ open: false, loading: false })
  const [activeTab, setActiveTab] = useState<'overview' | 'telemetry' | 'sensors' | 'triggers' | 'chat'>('overview')
  const triggerActivationState = useRef<Record<string, { min: boolean; max: boolean }>>({})
  const selectedDeviceRef = useRef('')
  const deviceSensorIdsRef = useRef<Set<string>>(new Set())
  const triggerMapRef = useRef<Record<string, TriggerListItem>>({})
  const toastTimerRef = useRef<number | null>(null)
  const dashboardTabs = [
    { id: 'overview', label: t('tab.overview') },
    { id: 'telemetry', label: t('tab.telemetry') },
    { id: 'sensors', label: t('tab.sensors') },
    { id: 'triggers', label: t('tab.triggers') },
    ...(isAdmin ? [{ id: 'chat', label: t('tab.chat') } as const] : []),
  ] as const

  const mergeLiveSensorSnapshot = useCallback((readings: TelemetryReading[]) => {
    if (readings.length === 0) {
      return
    }

    setLiveSensorSnapshots((previous) => {
      const next = { ...previous }

      for (const reading of readings) {
        const sensorValues = getReadingSensorValues(reading)
        if (Object.keys(sensorValues).length === 0) {
          continue
        }

        const deviceSnapshot = { ...(next[reading.deviceId] ?? {}) }
        for (const [sensorKey, value] of Object.entries(sensorValues)) {
          deviceSnapshot[sensorKey] = value
        }

        next[reading.deviceId] = deviceSnapshot
      }

      return next
    })
  }, [])

  useEffect(() => {
    let isMounted = true

    const processTriggerTransitions = (reading: TelemetryReading) => {
      if (reading.deviceId !== selectedDeviceRef.current) {
        return
      }

      const sensorValues = getReadingSensorValues(reading)

      const nextEvents: TriggerEvent[] = []

      for (const [sensor, trigger] of Object.entries(triggerMapRef.current)) {
        const value = sensorValues[sensor]
        if (value === undefined) {
          continue
        }

        const previousState = triggerActivationState.current[sensor] ?? { min: false, max: false }
        const nextState = { ...previousState }

        if (trigger.min !== undefined) {
          const isActive = value <= trigger.min
          if (isActive && !previousState.min) {
            nextEvents.push({
              id: `${reading.deviceId}-${sensor}-min-activation-${reading.createdAt}`,
              deviceId: reading.deviceId,
              targetDeviceId: trigger.targetDeviceId ?? reading.deviceId,
              sensor,
              type: 'activation',
              limitType: 'min',
              value,
              threshold: trigger.min,
              timestamp: reading.createdAt,
            })
          }

          if (!isActive && previousState.min) {
            nextEvents.push({
              id: `${reading.deviceId}-${sensor}-min-recovery-${reading.createdAt}`,
              deviceId: reading.deviceId,
              targetDeviceId: trigger.targetDeviceId ?? reading.deviceId,
              sensor,
              type: 'recovery',
              limitType: 'min',
              value,
              threshold: trigger.min,
              timestamp: reading.createdAt,
            })
          }

          nextState.min = isActive
        }

        if (trigger.max !== undefined) {
          const isActive = value >= trigger.max
          if (isActive && !previousState.max) {
            nextEvents.push({
              id: `${reading.deviceId}-${sensor}-max-activation-${reading.createdAt}`,
              deviceId: reading.deviceId,
              targetDeviceId: trigger.targetDeviceId ?? reading.deviceId,
              sensor,
              type: 'activation',
              limitType: 'max',
              value,
              threshold: trigger.max,
              timestamp: reading.createdAt,
            })
          }

          if (!isActive && previousState.max) {
            nextEvents.push({
              id: `${reading.deviceId}-${sensor}-max-recovery-${reading.createdAt}`,
              deviceId: reading.deviceId,
              targetDeviceId: trigger.targetDeviceId ?? reading.deviceId,
              sensor,
              type: 'recovery',
              limitType: 'max',
              value,
              threshold: trigger.max,
              timestamp: reading.createdAt,
            })
          }

          nextState.max = isActive
        }

        triggerActivationState.current[sensor] = nextState
      }

      if (nextEvents.length === 0) {
        return
      }

      setTriggerEvents((previous) => [...nextEvents, ...previous].slice(0, 12))

      const newestActivation = nextEvents.find((event) => event.type === 'activation')
      if (newestActivation) {
        setActiveTriggerEvent(newestActivation)
        setToastTriggerEvent(newestActivation)
        return
      }

      if (nextEvents.some((event) => event.type === 'recovery')) {
        setActiveTriggerEvent(null)
      }
    }

    async function loadTelemetry() {
      setIsLoading(true)
      setError('')

      try {
        const result = await loadDashboardTelemetry(queryClient, {
          scope: activeOrganizationScope,
          deviceId: selectedDeviceId,
          sensorId: selectedTelemetrySensor,
          mode: dataMode,
          period: dateFilterPeriod,
          startDate: customStartDate,
          endDate: customEndDate,
        }, () => isMounted)
        if (!result || !isMounted) return
        const { devices, sensors, readings } = result

        if (dataMode === 'live') {
          setLiveData(readings)
          mergeLiveSensorSnapshot(readings)
        } else {
          setTelemetry(readings)
        }

        setDeviceStatuses(
          devices.reduce<Record<string, string>>((result, device) => {
            result[device.deviceId] = device.status
            return result
          }, {}),
        )

        setDeviceTypes(
          devices.reduce<Record<string, string>>((result, device) => {
            result[device.deviceId] = device.deviceType ?? 'unknown'
            return result
          }, {}),
        )

        setDeviceSensors(sensors)

        const availableDeviceIds = [
          ...new Set([
            ...readings.map((reading) => reading.deviceId),
            ...devices.map((device) => device.deviceId),
          ]),
        ]

        if (!selectedDeviceId) {
          setSelectedDeviceId(availableDeviceIds[0] ?? '')
        }

        if (selectedDeviceId) {
          const latest = await queryClient.fetchQuery({
            queryKey: ['telemetry', activeOrganizationScope ?? null, 'latest', selectedDeviceId],
            queryFn: () => fetchLatestTelemetryByDeviceId(selectedDeviceId),
          })

          if (isMounted) {
            setLatestDeviceReading(latest)
          }
        } else {
          setLatestDeviceReading(readings[0] ?? null)
        }
      } catch {
        if (isMounted) {
          setError(translate('dash.loadFailed'))
        }
      } finally {
        if (isMounted) {
          setIsLoading(false)
        }
      }
    }

    void loadTelemetry()

    const cleanupSocket = createTelemetrySocket(
      activeOrganizationScope,
      (reading) => {
        if (!isMounted) {
          return
        }

        setError('')
        setLatestDeviceReading((previous) =>
          reading.deviceId === selectedDeviceId ? reading : previous,
        )

        setDeviceStatuses((previous) => ({
          ...previous,
          [reading.deviceId]: 'online',
        }))

        setSelectedDeviceId((previous) => previous || reading.deviceId)

        mergeLiveSensorSnapshot([reading])

        if (dataMode === 'live') {
          const selectedDevice = selectedDeviceRef.current
          const knownSensorIds = deviceSensorIdsRef.current
          const isSelectedDeviceReading =
            selectedDevice.length > 0 && reading.deviceId === selectedDevice
          const isKnownSensorReading =
            knownSensorIds.size === 0 ||
            (reading.sensorId ? knownSensorIds.has(reading.sensorId) : false)
          const isSelectedSensorReading =
            selectedTelemetrySensor === 'all' ||
            selectedTelemetrySensor === reading.sensorId

          if (isSelectedDeviceReading && !isKnownSensorReading) {
            return
          }

          if (isSelectedDeviceReading && !isSelectedSensorReading) {
            return
          }

          setUpdateQueue((previous) => [...previous, reading])
        }

        processTriggerTransitions(reading)
      },
      () => {
        if (isMounted) {
          setError(translate('dash.realtimeLost'))
        }
      },
    )

    const cleanupDeviceStatusSocket = createDeviceStatusSocket(
      activeOrganizationScope,
      (event) => {
        if (!isMounted) {
          return
        }

        setDeviceStatuses((previous) => ({
          ...previous,
          [event.deviceId]: event.newStatus,
        }))

        setSelectedDeviceId((previous) => previous || event.deviceId)      },
      () => {
        if (isMounted) {
          setError(translate('dash.realtimeLost'))
        }
      },
    )

    return () => {
      isMounted = false
      cleanupSocket()
      cleanupDeviceStatusSocket()
    }
  }, [
    activeOrganizationScope,
    queryClient,
    selectedDeviceId,
    selectedTelemetrySensor,
    dataMode,
    dateFilterPeriod,
    customStartDate,
    customEndDate,
    mergeLiveSensorSnapshot,
  ])

  useEffect(() => {
    if (!toastTriggerEvent) {
      return
    }

    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }

    toastTimerRef.current = window.setTimeout(() => {
      setToastTriggerEvent(null)
      toastTimerRef.current = null
    }, 5000)

    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
    }
  }, [toastTriggerEvent])

  const devices = useMemo(() => {
    const currentData = dataMode === 'live' ? liveData : telemetry

    return [
      ...new Set([
        ...currentData.map((reading) => reading.deviceId),
        ...Object.keys(deviceStatuses),
        ...(selectedDeviceId ? [selectedDeviceId] : []),
      ]),
    ]
  }, [telemetry, liveData, dataMode, deviceStatuses, selectedDeviceId])

  const deviceTelemetry = useMemo(() => {
    if (!selectedDeviceId) {
      return []
    }

    const data = dataMode === 'live' ? liveData : telemetry
    const filtered = data.filter(
      (reading) => reading.deviceId === selectedDeviceId,
    )

    if (dataMode === 'history' && filtered.length > 100) {
      return downsampleData(filtered, dateFilterPeriod)
    }

    return filtered
  }, [
    selectedDeviceId,
    telemetry,
    liveData,
    dataMode,
    dateFilterPeriod,
  ])

  useEffect(() => {
    if (dataMode !== 'history' || !selectedDeviceId || !dateFilterPeriod) {
      return
    }

    let cancelled = false
    const filter = { period: dateFilterPeriod, startDate: customStartDate, endDate: customEndDate }
    queryClient.fetchQuery({
      queryKey: ['telemetry', activeOrganizationScope ?? null, 'aggregate', selectedDeviceId, filter],
      queryFn: () => fetchTelemetryAggregate(selectedDeviceId, filter),
    })
      .then((result) => {
        if (!cancelled) setAggregate(result)
      })
      .catch(() => {
        console.warn('Failed to load telemetry aggregate')
        if (!cancelled) setAggregate(null)
      })

    queryClient.fetchQuery({
      queryKey: ['telemetry', activeOrganizationScope ?? null, 'trigger-events', selectedDeviceId, filter],
      queryFn: () => fetchTriggerEvents(selectedDeviceId, filter),
    })
      .then((result) => {
        if (!cancelled) setExecutionEvents(result)
      })
      .catch(() => {
        console.warn('Failed to load trigger events')
        if (!cancelled) setExecutionEvents([])
      })

    return () => {
      cancelled = true
    }
  }, [queryClient, activeOrganizationScope, dataMode, selectedDeviceId, dateFilterPeriod, customStartDate, customEndDate])

  const selectedDeviceStatus = selectedDeviceId
    ? deviceStatuses[selectedDeviceId] ?? 'unknown'
    : 'unknown'

  const availableSensors = useMemo(() => {
    const sensorSet = new Set<string>()

    for (const sensor of deviceSensors) {
      sensorSet.add(sensor.sensorId)
    }

    for (const reading of deviceTelemetry) {
      if (reading.sensorId) {
        sensorSet.add(reading.sensorId)
      }

      for (const sensorKey of Object.keys(getReadingSensorValues(reading))) {
        sensorSet.add(sensorKey)
      }
    }

    if (sensorSet.size === 0) {
      sensorSet.add('temperature')
    }

    return [...sensorSet]
  }, [deviceTelemetry, deviceSensors])

  const {
    activeTriggerSensor, setSelectedTriggerSensor, targetTriggerDeviceId, setTargetTriggerDeviceId,
    minThresholdInput, setMinThresholdInput, maxThresholdInput, setMaxThresholdInput,
    triggerMessage, triggerError, isSavingTrigger, deviceTriggers, isLoadingTriggers, deletingSensor,
    showFuzzyEditor, setShowFuzzyEditor, savedFuzzyConfig, setSavedFuzzyConfig,
    fuzzyConfigLoadedFor, setFuzzyConfigLoadedFor, isFuzzyValid, setIsFuzzyValid,
    handleSaveTrigger, handleEditTrigger, handleDeleteTrigger,
  } = useTriggerEditor(selectedDeviceId, availableSensors, activeOrganizationScope)

  const sensorCatalog = useMemo(() => {
    const sensorSet = new Set<string>()

    for (const sensor of deviceSensors) {
      sensorSet.add(sensor.sensorId)
    }

    for (const sensorKey of availableSensors) {
      sensorSet.add(sensorKey)
    }

    return [...sensorSet].sort((left, right) => left.localeCompare(right))
  }, [deviceSensors, availableSensors])

  const {
    isStreaming: isSelectedDeviceStreaming,
    isSending: isSendingStreamCommand,
    sendingSensorId,
    error: streamControlError,
    isSensorStreaming,
    toggleDevice: handleToggleDeviceStream,
    toggleSensor: handleToggleSensorStream,
    reset: resetStreamControl,
    clearPending: clearStreamPending,
  } = useStreamControl(selectedDeviceId, sensorCatalog, activeOrganizationScope)

  const resetScopedState = useCallback(() => {
    setSelectedDeviceId('')
    setLiveData([])
    setTelemetry([])
    setLatestDeviceReading(null)
    setDeviceSensors([])
    setDeviceStatuses({})
    setDeviceTypes({})
    setLiveSensorSnapshots({})
    setUpdateQueue([])
    setAggregate(null)
    setExecutionEvents([])
    resetStreamControl()
    setSelectedSensors([])
    setSelectedTelemetrySensor('all')
    setActiveTriggerEvent(null)
    setTriggerEvents([])
    setToastTriggerEvent(null)
    triggerActivationState.current = {}
  }, [resetStreamControl])
  const handleInvalidScope = useCallback(() => {
    resetScopedState()
    setSelectedOrganizationScope(null)
  }, [resetScopedState])
  const organizations = useOrganizations(session, selectedOrganizationScope, handleInvalidScope)

  const latestSensors = useMemo(() => {
    const latestBySensor: Record<string, number> = {}

    if (dataMode === 'live' && selectedDeviceId) {
      const snapshot = liveSensorSnapshots[selectedDeviceId]
      if (snapshot) {
        for (const [sensorKey, value] of Object.entries(snapshot)) {
          latestBySensor[sensorKey] = value
        }
      }
    }

    const readings = latestDeviceReading
      ? [latestDeviceReading, ...deviceTelemetry]
      : deviceTelemetry

    for (const reading of readings) {
      const sensorValues = getReadingSensorValues(reading)

      for (const [sensorKey, value] of Object.entries(sensorValues)) {
        if (!(sensorKey in latestBySensor)) {
          latestBySensor[sensorKey] = value
        }
      }
    }

    return Object.keys(latestBySensor).length > 0 ? latestBySensor : null
  }, [dataMode, deviceTelemetry, latestDeviceReading, liveSensorSnapshots, selectedDeviceId])

  const triggerMapBySensor = useMemo(() => {
    const map: Record<string, TriggerListItem> = {}
    for (const trigger of deviceTriggers) {
      map[trigger.sensorId] = trigger
    }

    return map
  }, [deviceTriggers])

  useEffect(() => {
    selectedDeviceRef.current = selectedDeviceId
  }, [selectedDeviceId])

  useEffect(() => {
    deviceSensorIdsRef.current = new Set(
      deviceSensors
        .map((sensor) => sensor.sensorId.trim())
        .filter((sensorId) => sensorId.length > 0),
    )
  }, [deviceSensors])

  useEffect(() => {
    triggerMapRef.current = triggerMapBySensor
  }, [triggerMapBySensor])

  const visibleSensors = useMemo(() => {
    if (availableSensors.length === 0) {
      return []
    }

    if (selectedSensors.length === 0) {
      return availableSensors
    }

    const filtered = selectedSensors.filter((sensorKey) =>
      availableSensors.includes(sensorKey),
    )

    return filtered.length > 0 ? filtered : availableSensors
  }, [availableSensors, selectedSensors])

  const formatSensorLabel = (sensorKey: string) => {
    if (sensorKey === 'co2') {
      return 'CO₂'
    }

    if (sensorKey === 'dht11-temp') {
      return 'DHT11 Temp'
    }

    if (sensorKey === 'dht11-humidity' || sensorKey === 'humidity_dht11') {
      return 'DHT11 Humidity'
    }

    if (sensorKey === 'signal_strength') {
      return 'Signal Strength'
    }

    return sensorKey
      .split('_')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
  }

  const getSensorUnit = (sensorKey: string) => {
    if (sensorKey === 'temperature' || sensorKey === 'dht11-temp') {
      return '°C'
    }

    if (sensorKey === 'humidity' || sensorKey === 'humidity_dht11' || sensorKey === 'dht11-humidity') {
      return '%'
    }

    if (sensorKey === 'signal_strength') {
      return 'dBm'
    }

    if (sensorKey === 'co2') {
      return 'ppm'
    }

    return ''
  }

  const handleToggleSensor = useCallback(
    (sensorKey: string) => {
      setSelectedSensors((previous) => {
        const currentSelection =
          previous.length === 0 ? [...availableSensors] : [...previous]

        if (currentSelection.includes(sensorKey)) {
          const remaining = currentSelection.filter((key) => key !== sensorKey)
          return remaining.length > 0 ? remaining : previous
        }

        return [...currentSelection, sensorKey]
      })
    },
    [availableSensors],
  )

  const handleDateFilterChange = useCallback(
    (period: DateFilterPeriod, startDate?: string, endDate?: string) => {
      setDateFilterPeriod(period)
      setCustomStartDate(startDate)
      setCustomEndDate(endDate)
    },
    [],
  )

  const handleSelectDevice = (deviceId: string) => {
    setSelectedDeviceId(deviceId)
    clearStreamPending()
    setSelectedTelemetrySensor('all')
    setActiveTab('sensors')
    triggerActivationState.current = {}
    setActiveTriggerEvent(null)
    setTriggerEvents([])
    setToastTriggerEvent(null)
  }

  const handleOpenSensorTelemetry = (sensorId: string) => {
    setSelectedTelemetrySensor(sensorId)
    setActiveTab('telemetry')
  }

  const handleConfigureSensorTrigger = (sensorId: string) => {
    setSelectedTriggerSensor(sensorId)
    setActiveTab('triggers')
  }

  const handleOrganizationScopeChange = (organizationId: number | null) => {
    if (organizationId === selectedOrganizationScope) return
    resetScopedState()
    setSelectedOrganizationScope(organizationId)
    saveOrganizationScope(organizationId)
  }

  const formatEventTime = (timestamp: string) => {
    const parsedDate = new Date(timestamp)
    if (Number.isNaN(parsedDate.getTime())) {
      return timestamp
    }

    return parsedDate.toLocaleTimeString(getLocaleTag())
  }

  const formatEventDescription = (event: TriggerEvent) => {
    const sensorLabel = formatSensorLabel(event.sensor)
    const unit = getSensorUnit(event.sensor)
    const limitText = event.limitType === 'max' ? t('events.above') : t('events.below')
    const params = { sensor: sensorLabel, limit: limitText, value: event.value, unit, threshold: event.threshold }

    if (event.type === 'activation') {
      return t('events.alert', params)
    }

    return t('events.normalized', params)
  }

  return (
    <main className="dashboard">
      {toastTriggerEvent && (
        <div className="trigger-toast" role="status" aria-live="polite">
          <p className="trigger-event-text">{formatEventDescription(toastTriggerEvent)}</p>
          <p className="trigger-event-meta">
            {t('events.metaToast', { source: toastTriggerEvent.deviceId, target: toastTriggerEvent.targetDeviceId, time: formatEventTime(toastTriggerEvent.timestamp) })}
          </p>
        </div>
      )}

      <header className="dashboard-header">
        <div>
          <h1 className="dashboard-title">{title}</h1>

          {selectedDeviceId && (
            <p className="device-status">
              {t('common.status')}:{' '}
              <span
                className={`device-status-value device-status-${selectedDeviceStatus}`}
              >
                {selectedDeviceStatus}
              </span>
            </p>
          )}

          {session && (
            <p className="dashboard-session">
              {t('dash.signedInAs')} <strong>{session.email}</strong> ·
              <span className={`dashboard-role-badge dashboard-role-${session.role}`}>{session.role}</span>
              {session.role === 'organization' ? ` · Org ${session.organizationId}` : ''}
              {session.role === 'admin' && activeOrganizationScope
                ? ` · ${t('dash.scopeOrg', { id: activeOrganizationScope })}`
                : session.role === 'admin'
                  ? ` · ${t('dash.scopeAll')}`
                  : ''}
            </p>
          )}
        </div>

        <div className="dashboard-header-actions">
          {devices.length > 0 && (
            <DeviceSelector
              devices={devices}
              selectedDeviceId={selectedDeviceId}
              onChange={handleSelectDevice}
              deviceTypes={deviceTypes}
            />
          )}

          <button
            type="button"
            className={`dashboard-logout-button dashboard-stream-button ${isSelectedDeviceStreaming ? 'dashboard-stream-button-stop' : 'dashboard-stream-button-start'}`}
            onClick={() => {
              void handleToggleDeviceStream()
            }}
            disabled={!selectedDeviceId || isSendingStreamCommand}
          >
            {isSendingStreamCommand
              ? t('common.sending')
              : isSelectedDeviceStreaming
                ? t('dash.stopMqtt')
                : t('dash.startMqtt')}
          </button>

          <button
            type="button"
            className="dashboard-logout-button"
            onClick={() => setSettingsOpen(true)}
            aria-label={t('settings.open')}
            title={t('settings.open')}
          >
            ⚙ {t('settings.open')}
          </button>

          <button
            type="button"
            className="dashboard-logout-button"
            onClick={() => clearSession()}
          >
            {t('common.logout')}
          </button>
        </div>
      </header>

      {streamControlError && <p className="dashboard-message">{streamControlError}</p>}

      <nav className="dashboard-tabs" role="tablist" aria-label={t('tab.aria')}>
        {dashboardTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`dashboard-tab ${activeTab === tab.id ? 'dashboard-tab-active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {isLoading && (
        <p className="dashboard-message">{t('dash.loadingTelemetry')}</p>
      )}

      {error && <p className="dashboard-message">{error}</p>}

      {!isLoading && !error && devices.length === 0 && (
        <p className="dashboard-message">{t('dash.noTelemetry')}</p>
      )}


      {activeTab === 'overview' && (
        <section className="dashboard-tab-panel dashboard-overview-panel">
          <div className="dashboard-split-grid">
            <DeviceMetaPanel meta={latestDeviceReading?.meta} />

            <section className="dashboard-card dashboard-card-soft">
              <p className="dashboard-card-eyebrow">{t('overview.eyebrow')}</p>
              <h2 className="dashboard-card-title">{t('overview.title')}</h2>
              <p className="dashboard-card-copy">
                {t('overview.copy')}
              </p>
              <div className="dashboard-stat-row">
                <div>
                  <span className="dashboard-stat-label">{t('overview.device')}</span>
                  <strong className="dashboard-stat-value">{selectedDeviceId || t('overview.notSelected')}</strong>
                </div>
                <div>
                  <span className="dashboard-stat-label">{t('overview.sensors')}</span>
                  <strong className="dashboard-stat-value">{availableSensors.length}</strong>
                </div>
                <div>
                  <span className="dashboard-stat-label">{t('common.status')}</span>
                  <strong className={`dashboard-stat-value device-status-value device-status-${selectedDeviceStatus}`}>
                    {selectedDeviceStatus}
                  </strong>
                </div>
                <div>
                  <span className="dashboard-stat-label">{t('common.type')}</span>
                  <strong className="dashboard-stat-value">
                    {deviceTypes[selectedDeviceId] ?? 'unknown'}
                  </strong>
                </div>
              </div>
            </section>
          </div>
        </section>
      )}

      {activeTab === 'telemetry' && (
        <section className="dashboard-tab-panel">
          <DataModeSelector mode={dataMode} onChange={setDataMode} />

          {selectedDeviceId && (
            <section className="dashboard-card dashboard-card-soft telemetry-sensor-filter">
              <label className="trigger-field">
                <span>{t('telemetry.filterBySensor')}</span>
                <select
                  value={selectedTelemetrySensor}
                  onChange={(event) => setSelectedTelemetrySensor(event.target.value)}
                >
                  <option value="all">{t('telemetry.allSensors')}</option>
                  {availableSensors.map((sensorKey) => (
                    <option key={sensorKey} value={sensorKey}>
                      {formatSensorLabel(sensorKey)}
                    </option>
                  ))}
                </select>
              </label>
            </section>
          )}

          {selectedDeviceId && dataMode === 'history' && (
            <DateFilter
              onFilterChange={handleDateFilterChange}
              selectedPeriod={dateFilterPeriod}
            />
          )}

          {dataMode === 'live' && (
            <div className="dashboard-banner dashboard-banner-live">
              {t('telemetry.liveBanner')}
            </div>
          )}

          {dataMode === 'history' && deviceTelemetry.length > 0 && (() => {
            const originalData = telemetry.filter(
              (reading) => reading.deviceId === selectedDeviceId,
            )
            const isDownsampled =
              originalData.length > 100 &&
              deviceTelemetry.length < originalData.length

            return isDownsampled ? (
              <div className="dashboard-banner dashboard-banner-warning">
                {t('telemetry.downsampled', { shown: deviceTelemetry.length, total: originalData.length })}
              </div>
            ) : null
          })()}

          <SensorVisibilitySelector
            sensors={availableSensors}
            selectedSensors={visibleSensors}
            onToggleSensor={handleToggleSensor}
          />

          <section className="sensor-grid">
            {visibleSensors.map((sensorKey) => (
              <SensorCard
                key={sensorKey}
                label={formatSensorLabel(sensorKey)}
                value={latestSensors?.[sensorKey] ?? null}
                unit={getSensorUnit(sensorKey)}
              />
            ))}
          </section>

          <div className="dashboard-chart-shell">
            <Suspense
              fallback={
                <div className="dashboard-loading-chart">
                  {t('dash.loadingChart')}
                </div>
              }
            >
              <TelemetryLineChart
                data={deviceTelemetry}
                statsData={
                  dataMode === 'history'
                    ? telemetry.filter((reading) => reading.deviceId === selectedDeviceId)
                    : undefined
                }
                mode={dataMode}
                aggregate={dataMode === 'history' ? aggregate : null}
                triggers={deviceTriggers}
                triggerEvents={dataMode === 'history' ? executionEvents : []}
                deviceId={selectedDeviceId}
                selectedSensors={visibleSensors}
              />
            </Suspense>
          </div>
        </section>
      )}

      {activeTab === 'sensors' && (
        <section className="dashboard-tab-panel">
          <section className="dashboard-card dashboard-card-soft">
            <p className="dashboard-card-eyebrow">{t('sensorsTab.eyebrow')}</p>
            <h2 className="dashboard-card-title">{t('sensorsTab.title')}</h2>
            <p className="dashboard-card-copy">
              {t('sensorsTab.copy')}
            </p>
          </section>

          {!selectedDeviceId && (
            <p className="dashboard-message">{t('sensorsTab.pickDevice')}</p>
          )}

          {selectedDeviceId && sensorCatalog.length === 0 && (
            <p className="dashboard-message">{t('sensorsTab.none')}</p>
          )}

          {selectedDeviceId && sensorCatalog.length > 0 && (
            <section className="dashboard-card">
              <table className="trigger-table">
                <thead>
                  <tr>
                    <th>{t('sensorsTab.sensorId')}</th>
                    <th>{t('sensorsTab.name')}</th>
                    <th>{t('sensorsTab.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sensorCatalog.map((sensorId) => (
                    <tr key={sensorId}>
                      <td>{sensorId}</td>
                      <td>{formatSensorLabel(sensorId)}</td>
                      <td className="trigger-actions-cell">
                        <button
                          type="button"
                          onClick={() => handleOpenSensorTelemetry(sensorId)}
                        >
                          {t('sensorsTab.telemetry')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfigureSensorTrigger(sensorId)}
                        >
                          {t('sensorsTab.trigger')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void handleToggleSensorStream(sensorId)
                          }}
                          disabled={sendingSensorId === sensorId}
                        >
                          {sendingSensorId === sensorId
                            ? t('common.sending')
                            : isSensorStreaming(sensorId)
                              ? t('sensorsTab.stopData')
                              : t('sensorsTab.startData')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </section>
      )}

      {activeTab === 'triggers' && (
        <section className="dashboard-tab-panel">
          <section className="trigger-panel dashboard-card">
            <div className="trigger-panel-header">
              <div>
                <p className="dashboard-card-eyebrow">{t('trigger.eyebrow')}</p>
                <h2 className="trigger-title">{t('trigger.title')}</h2>
              </div>
              <p className="dashboard-card-copy">
                {t('trigger.copy')}
              </p>
            </div>

            <form className="trigger-form" onSubmit={handleSaveTrigger}>
              <label className="trigger-field">
                <span>{t('trigger.sensor')}</span>
                <select
                  value={activeTriggerSensor}
                  onChange={(event) => setSelectedTriggerSensor(event.target.value)}
                  disabled={availableSensors.length === 0}
                >
                  {availableSensors.length === 0 && (
                    <option value="temperature">{t('trigger.defaultSensor')}</option>
                  )}
                  {availableSensors.map((sensorKey) => (
                    <option key={sensorKey} value={sensorKey}>
                      {formatSensorLabel(sensorKey)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="trigger-field">
                <span>{t('chart.min')}</span>
                <input
                  type="number"
                  step="0.1"
                  value={minThresholdInput}
                  onChange={(event) => setMinThresholdInput(event.target.value)}
                />
              </label>
              <label className="trigger-field">
                <span>{t('chart.max')}</span>
                <input
                  type="number"
                  step="0.1"
                  value={maxThresholdInput}
                  onChange={(event) => setMaxThresholdInput(event.target.value)}
                />
              </label>
              <label className="trigger-field">
                <span>{t('trigger.targetDevice')}</span>
                <select
                  value={targetTriggerDeviceId || selectedDeviceId}
                  onChange={(event) => setTargetTriggerDeviceId(event.target.value)}
                  disabled={devices.length === 0}
                >
                  {devices.map((deviceId) => (
                    <option key={deviceId} value={deviceId}>
                      {deviceId}
                    </option>
                  ))}
                </select>
              </label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button type="submit" disabled={isSavingTrigger || !selectedDeviceId || (savedFuzzyConfig !== null && !isFuzzyValid)}>
                  {isSavingTrigger ? t('common.saving') : t('trigger.save')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (showFuzzyEditor) {
                      setFuzzyConfigLoadedFor('')
                    }
                    setShowFuzzyEditor((show) => !show)
                  }}
                  disabled={!selectedDeviceId}
                >
                  {showFuzzyEditor ? t('trigger.closeFuzzy') : t('trigger.openFuzzy')}
                </button>
              </div>
            </form>

            {showFuzzyEditor &&
              selectedDeviceId &&
              activeTriggerSensor &&
              fuzzyConfigLoadedFor === `${selectedDeviceId}:${activeTriggerSensor}` && (
              <div style={{ marginTop: 12 }}>
                <FuzzyTriggerEditor deviceId={selectedDeviceId} sensorId={activeTriggerSensor} availableSensors={availableSensors} initialFuzzyConfig={savedFuzzyConfig} onChange={(cfg) => setSavedFuzzyConfig(cfg)} onValidChange={(v) => setIsFuzzyValid(v)} />
              </div>
            )}

            <div className="trigger-list">
              <h3 className="trigger-list-title">{t('trigger.configured')}</h3>
              {isLoadingTriggers && <p className="dashboard-message">{t('trigger.loading')}</p>}
              {!isLoadingTriggers && deviceTriggers.length === 0 && (
                <p className="dashboard-message">{t('trigger.none')}</p>
              )}
              {!isLoadingTriggers && deviceTriggers.length > 0 && (
                <table className="trigger-table">
                  <thead>
                    <tr>
                      <th>{t('trigger.sensor')}</th>
                      <th>{t('chart.min')}</th>
                      <th>{t('chart.max')}</th>
                      <th>{t('trigger.targetDevice')}</th>
                      <th>{t('trigger.actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deviceTriggers.map((trigger) => (
                      <>
                      <tr key={trigger.sensorId}>
                        <td>{formatSensorLabel(trigger.sensorId)}</td>
                        <td>{trigger.min !== undefined ? trigger.min : '-'}</td>
                        <td>{trigger.max !== undefined ? trigger.max : '-'}</td>
                        <td>{trigger.targetDeviceId ?? selectedDeviceId}</td>
                        <td className="trigger-actions-cell">
                          <button
                            type="button"
                            onClick={() => handleEditTrigger(trigger)}
                            disabled={deletingSensor === trigger.sensorId}
                          >
                            {t('common.edit')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTrigger(trigger.sensorId)}
                            disabled={deletingSensor === trigger.sensorId}
                          >
                            {deletingSensor === trigger.sensorId ? t('common.deleting') : t('common.delete')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!selectedDeviceId) return
                              setPreviewModal({ open: true, sensorId: trigger.sensorId, loading: true })
                              // attempt to find a current value for the sensor
                              const sensorVal = liveSensorSnapshots[selectedDeviceId]?.[trigger.sensorId] ?? latestDeviceReading?.sensors?.[trigger.sensorId]
                              const inputs = sensorVal !== undefined ? { [trigger.sensorId]: sensorVal } : {}
                              try {
                                const res = await evaluateSavedTrigger(selectedDeviceId, trigger.sensorId, inputs)
                                setPreviewModal({ open: true, sensorId: trigger.sensorId, loading: false, result: res })
                              } catch (previewError) {
                                setPreviewModal({
                                  open: true,
                                  sensorId: trigger.sensorId,
                                  loading: false,
                                  error: previewError instanceof Error
                                    ? previewError.message
                                    : translate('trigger.previewFailed'),
                                })
                              }
                            }}
                            disabled={!selectedDeviceId}
                          >
                            {t('common.preview')}
                          </button>
                        </td>
                      </tr>
                      
                      </>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {triggerMessage && <p className="dashboard-message">{triggerMessage}</p>}
            {triggerError && <p className="dashboard-message">{triggerError}</p>}
          </section>

          <section className="trigger-events-panel dashboard-card">
            <div className="trigger-panel-header">
              <div>
                <p className="dashboard-card-eyebrow">{t('events.eyebrow')}</p>
                <h2 className="trigger-title">{t('events.title')}</h2>
              </div>
            </div>

            {activeTriggerEvent ? (
              <div className="trigger-event-active">
                <p className="trigger-event-text">{formatEventDescription(activeTriggerEvent)}</p>
                <p className="trigger-event-meta">
                  {t('events.metaActive', { device: activeTriggerEvent.deviceId, time: formatEventTime(activeTriggerEvent.timestamp) })}
                </p>
              </div>
            ) : (
              <p className="dashboard-message">{t('events.noActive')}</p>
            )}

            <div className="trigger-event-history">
              <h3 className="trigger-list-title">{t('events.recent')}</h3>
              {triggerEvents.length === 0 ? (
                <p className="dashboard-message">{t('events.none')}</p>
              ) : (
                <ul className="trigger-event-list">
                  {triggerEvents.map((event) => (
                    <li key={event.id} className="trigger-event-item">
                      <p className="trigger-event-text">{formatEventDescription(event)}</p>
                      <p className="trigger-event-meta">
                        {t('events.metaItem', { device: event.deviceId, time: formatEventTime(event.timestamp) })}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </section>
      )}

      {activeTab === 'chat' && isAdmin && (
        <section className="dashboard-tab-panel">
          <AdminChatPanel />
        </section>
      )}

      {previewModal.open && (
        <div
          role="dialog"
          aria-modal="true"
          className="preview-modal-backdrop"
          onClick={() => setPreviewModal({ open: false, loading: false })}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1200,
          }}
        >
          <div
            className="preview-modal-content"
            role="document"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#fff',
              borderRadius: 8,
              padding: 16,
              width: 'min(900px, 95%)',
              maxHeight: '80vh',
              overflow: 'auto',
              boxShadow: '0 8px 24px rgba(0,0,0,0.2)'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>{t('trigger.previewTitle')} — {previewModal.sensorId ? formatSensorLabel(previewModal.sensorId) : ''}</h3>
              <div>
                <button type="button" onClick={() => setPreviewModal({ open: false, loading: false })}>{t('common.close')}</button>
              </div>
            </div>

            <div>
              {previewModal.loading ? (
                <p>{t('trigger.previewLoading')}</p>
              ) : previewModal.error ? (
                <div className="dashboard-message">{t('common.error')}: {previewModal.error}</div>
              ) : (
                <pre style={{ maxHeight: '60vh', overflow: 'auto', background: '#f7f7f7', padding: 12 }}>{JSON.stringify(previewModal.result, null, 2)}</pre>
              )}
            </div>
          </div>
        </div>
      )}

      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          organizations={session?.role === 'admin' ? organizations : undefined}
          selectedOrganizationScope={selectedOrganizationScope}
          onOrganizationChange={handleOrganizationScopeChange}
        />
      )}
    </main>
  )
}
