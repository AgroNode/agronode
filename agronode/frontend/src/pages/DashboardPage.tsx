import { useCallback, useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import {
  fetchTelemetryAggregate,
  fetchTriggerEvents,
  fetchLatestTelemetryByDeviceId,
  downsampleData,
  getReadingSensorValues,
  loadDashboardTelemetry,
  useDashboardRealtime,
  TelemetryPanel,
  type DateFilterPeriod,
} from '../features/telemetry'
import { DeviceSelector, OverviewPanel, useStreamControl } from '../features/devices'
import {
  TriggerPreviewModal,
  TriggersPanel,
  useTriggerEditor,
  useTriggerEventFormat,
  useTriggerPreview,
} from '../features/triggers'
import { useOrganizations } from '../features/organizations'
import { AdminChatPanel } from '../features/admin-chat'
import {
  formatSensorLabel,
  SensorsPanel,
} from '../features/sensors'
import { SettingsModal } from '../components/SettingsModal'
import { translate, useI18n } from '../i18n'
import { clearSession, loadOrganizationScope, loadSession, saveOrganizationScope } from '../features/auth'
import type { TelemetryAggregate, TriggerExecutionEvent, TelemetryReading, TriggerListItem, DeviceSensor } from '../types/telemetry'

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
  const [activeTab, setActiveTab] = useState<'overview' | 'telemetry' | 'sensors' | 'triggers' | 'chat'>('overview')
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

    return () => {
      isMounted = false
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

  const triggerEditor = useTriggerEditor(selectedDeviceId, availableSensors, activeOrganizationScope)
  const { deviceTriggers, setSelectedTriggerSensor } = triggerEditor
  const triggerPreview = useTriggerPreview(selectedDeviceId, activeOrganizationScope)
  const { closePreview } = triggerPreview

  const triggerMapBySensor = useMemo(() => {
    const map: Record<string, TriggerListItem> = {}
    for (const trigger of deviceTriggers) {
      map[trigger.sensorId] = trigger
    }
    return map
  }, [deviceTriggers])

  const { activeTriggerEvent, triggerEvents, toastTriggerEvent, resetEvents, reset: resetRealtime } =
    useDashboardRealtime({
      scope: activeOrganizationScope,
      selectedDeviceId,
      selectedTelemetrySensor,
      mode: dataMode,
      sensors: deviceSensors,
      triggers: triggerMapBySensor,
      mergeSnapshot: mergeLiveSensorSnapshot,
      setLiveData,
      setLatestReading: setLatestDeviceReading,
      setStatuses: setDeviceStatuses,
      setSelectedDevice: setSelectedDeviceId,
      setError,
    })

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
    resetRealtime()
    closePreview()
    setAggregate(null)
    setExecutionEvents([])
    resetStreamControl()
    setSelectedSensors([])
    setSelectedTelemetrySensor('all')
  }, [closePreview, resetRealtime, resetStreamControl])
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
    closePreview()
    clearStreamPending()
    setSelectedTelemetrySensor('all')
    setActiveTab('sensors')
    resetEvents()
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

  const { formatTime: formatEventTime, describe: formatEventDescription } = useTriggerEventFormat()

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
        <OverviewPanel
          selectedDeviceId={selectedDeviceId}
          sensorCount={availableSensors.length}
          selectedDeviceStatus={selectedDeviceStatus}
          selectedDeviceType={deviceTypes[selectedDeviceId] ?? 'unknown'}
          meta={latestDeviceReading?.meta}
        />
      )}

      {activeTab === 'telemetry' && (
        <TelemetryPanel
          selectedDeviceId={selectedDeviceId}
          selectedTelemetrySensor={selectedTelemetrySensor}
          availableSensors={availableSensors}
          visibleSensors={visibleSensors}
          latestSensors={latestSensors}
          telemetry={telemetry}
          deviceTelemetry={deviceTelemetry}
          dataMode={dataMode}
          dateFilterPeriod={dateFilterPeriod}
          aggregate={aggregate}
          executionEvents={executionEvents}
          deviceTriggers={deviceTriggers}
          onChangeMode={setDataMode}
          onSelectSensor={setSelectedTelemetrySensor}
          onFilterChange={handleDateFilterChange}
          onToggleSensor={handleToggleSensor}
        />
      )}

      {activeTab === 'sensors' && (
        <SensorsPanel
          deviceId={selectedDeviceId}
          sensors={sensorCatalog}
          formatSensorLabel={formatSensorLabel}
          onTelemetry={handleOpenSensorTelemetry}
          onTrigger={handleConfigureSensorTrigger}
          onToggleStream={(sensorId) => { void handleToggleSensorStream(sensorId) }}
          isStreaming={isSensorStreaming}
          sendingSensorId={sendingSensorId}
        />
      )}

      {activeTab === 'triggers' && (
        <TriggersPanel
          deviceId={selectedDeviceId}
          devices={devices}
          availableSensors={availableSensors}
          editor={triggerEditor}
          preview={triggerPreview}
          getSensorValue={(sensorId) =>
            liveSensorSnapshots[selectedDeviceId]?.[sensorId] ?? latestDeviceReading?.sensors?.[sensorId]}
          activeEvent={activeTriggerEvent}
          events={triggerEvents}
        />
      )}

      {activeTab === 'chat' && isAdmin && (
        <section className="dashboard-tab-panel">
          <AdminChatPanel />
        </section>
      )}

      <TriggerPreviewModal preview={triggerPreview} />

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
