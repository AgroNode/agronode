import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import {
  downsampleData,
  exportTelemetryCsv,
  fetchLatestTelemetryByDeviceId,
  fetchTelemetryAggregate,
  fetchTriggerEvents,
  groupSamples,
  loadDashboardTelemetry,
  mergeSensorSnapshots,
  recentValues,
  TelemetryPanel,
  useDashboardRealtime,
  type DateFilterPeriod,
  type SensorSnapshots,
} from '../features/telemetry'
import { DeviceMetaPanel, DeviceSelector, OverviewPanel, useStreamControl } from '../features/devices'
import {
  FuzzyTriggerEditor,
  TriggerEventsPanel,
  TriggerPreviewModal,
  TriggersPanel,
  useTriggerEditor,
  useTriggerPreview,
} from '../features/triggers'
import { useOrganizations } from '../features/organizations'
import { fetchLocations, locationsQueryKey, LocationFilter, useLocationFilter } from '../features/locations'
import { ZonesPanel } from '../features/zones'
import { ManagementPanel } from '../features/management'
import { AdminChatPanel } from '../features/admin-chat'
import { limitState, SensorsPanel } from '../features/sensors'
import { AlarmBanner, AlarmToast, ConnectionBanner } from '../components/Alarms'
import { DeviceStatusLine } from '../components/DeviceStatusLine'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { LogoMark, Wordmark } from '../components/Logo'
import { OrganizationSelect } from '../components/OrganizationSelect'
import { SettingsPage } from '../components/SettingsPage'
import { translate, useI18n, type TranslationKey } from '../i18n'
import { clearSession, loadOrganizationScope, loadSession, saveOrganizationScope } from '../features/auth'
import type { Farm } from '../types/location'
import type { DeviceSensor, TelemetryAggregate, TelemetryReading, TriggerExecutionEvent, TriggerListItem } from '../types/telemetry'

type Tab = 'overview' | 'telemetry' | 'sensors' | 'triggers' | 'chat'
type View = Tab | 'settings' | 'management' | 'zones' | 'fuzzy'

const NO_FARMS: Farm[] = []

const GENERAL_TITLES = { settings: 'settings.title', management: 'manage.title', zones: 'zones.title' } as const satisfies Partial<Record<View, TranslationKey>>

const TABS: Tab[] = ['overview', 'telemetry', 'sensors', 'triggers', 'chat']

export function DashboardPage() {
  const session = useMemo(() => loadSession(), [])
  const queryClient = useQueryClient()
  const { t } = useI18n()
  const sessionOrganizationId = session?.organizationId
  const isAdmin = session?.role === 'admin'
  const [selectedOrganizationScope, setSelectedOrganizationScope] = useState<number | null>(() =>
    session?.role === 'organization' && session.organizationId
      ? session.organizationId
      : loadOrganizationScope(),
  )
  const activeOrganizationScope = isAdmin ? selectedOrganizationScope ?? undefined : sessionOrganizationId

  const [telemetry, setTelemetry] = useState<TelemetryReading[]>([])
  const [liveData, setLiveData] = useState<TelemetryReading[]>([])
  const [snapshots, setSnapshots] = useState<SensorSnapshots>({})
  const [deviceStatuses, setDeviceStatuses] = useState<Record<string, string>>({})
  const [deviceTypes, setDeviceTypes] = useState<Record<string, string>>({})
  const [deviceZones, setDeviceZones] = useState<Record<string, number | undefined>>({})
  const [latestDeviceReading, setLatestDeviceReading] = useState<TelemetryReading | null>(null)
  const [selectedDeviceId, setSelectedDeviceId] = useState('')
  const [hiddenSensors, setHiddenSensors] = useState<string[]>([])
  const [deviceSensors, setDeviceSensors] = useState<DeviceSensor[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [dataMode, setDataMode] = useState<'live' | 'history'>('live')
  const [dateFilterPeriod, setDateFilterPeriod] = useState<DateFilterPeriod>('hour')
  const [customStartDate, setCustomStartDate] = useState<string>()
  const [customEndDate, setCustomEndDate] = useState<string>()
  const [aggregate, setAggregate] = useState<TelemetryAggregate | null>(null)
  const [executionEvents, setExecutionEvents] = useState<TriggerExecutionEvent[]>([])
  const [view, setView] = useState<View>('overview')
  const [organizationsVersion, setOrganizationsVersion] = useState(0)
  const [devicesVersion, setDevicesVersion] = useState(0)
  const [fuzzySensor, setFuzzySensor] = useState('')
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const menuCloseRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!isMenuOpen) return
    const opener = menuButtonRef.current
    menuCloseRef.current?.focus()
    // On a wide screen the menu is always visible and has no close button.
    const wide = window.matchMedia('(min-width: 821px)')
    const close = () => setIsMenuOpen(false)
    wide.addEventListener('change', close)
    return () => {
      wide.removeEventListener('change', close)
      opener?.focus()
    }
  }, [isMenuOpen])

  const mergeSnapshot = useCallback((readings: TelemetryReading[]) => {
    if (readings.length > 0) setSnapshots((previous) => mergeSensorSnapshots(previous, readings))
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
          sensorId: 'all',
          mode: dataMode,
          period: dateFilterPeriod,
          startDate: customStartDate,
          endDate: customEndDate,
        }, () => isMounted)
        if (!result || !isMounted) return
        const { devices, sensors, readings } = result

        if (dataMode === 'live') {
          setLiveData(readings)
          mergeSnapshot(readings)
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

        setDeviceZones(Object.fromEntries(devices.map((device) => [device.deviceId, device.zoneId])))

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
            if (latest) mergeSnapshot([latest])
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
    dataMode,
    dateFilterPeriod,
    customStartDate,
    customEndDate,
    mergeSnapshot,
    devicesVersion,
  ])

  const devices = useMemo(() => {
    const currentData = dataMode === 'live' ? liveData : telemetry

    return [
      ...new Set([
        ...currentData.map((reading) => reading.deviceId),
        ...Object.keys(deviceStatuses),
        ...(selectedDeviceId ? [selectedDeviceId] : []),
      ]),
    ].sort((left, right) => left.localeCompare(right))
  }, [telemetry, liveData, dataMode, deviceStatuses, selectedDeviceId])

  const { data: farms = NO_FARMS } = useQuery({
    queryKey: locationsQueryKey(activeOrganizationScope),
    queryFn: () => fetchLocations(),
    enabled: session !== null,
  })
  const locationFilter = useLocationFilter(farms)
  const deviceLocations = Object.fromEntries(devices.flatMap((deviceId) => {
    const place = locationFilter.placeOf(deviceZones[deviceId])
    return place ? [[deviceId, place.path]] : []
  }))

  const periodTelemetry = useMemo(
    () => (dataMode === 'live' ? liveData : telemetry).filter((reading) => reading.deviceId === selectedDeviceId),
    [selectedDeviceId, telemetry, liveData, dataMode],
  )
  const deviceTelemetry = useMemo(
    () => (dataMode === 'history' ? downsampleData(periodTelemetry, dateFilterPeriod) : periodTelemetry),
    [periodTelemetry, dataMode, dateFilterPeriod],
  )
  const liveSamples = useMemo(
    () => groupSamples(liveData.filter((reading) => reading.deviceId === selectedDeviceId)),
    [liveData, selectedDeviceId],
  )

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

  const snapshot = useMemo(() => snapshots[selectedDeviceId] ?? {}, [snapshots, selectedDeviceId])
  // Rebuilt only when a sensor appears, not with every reading.
  const sensorKey = JSON.stringify([...new Set([
    ...deviceSensors.filter((sensor) => sensor.deviceId === selectedDeviceId).map((sensor) => sensor.sensorId),
    ...Object.keys(snapshot),
  ])].sort((left, right) => left.localeCompare(right)))
  const sensors = useMemo(() => JSON.parse(sensorKey) as string[], [sensorKey])

  const triggerEditor = useTriggerEditor(selectedDeviceId, sensors, activeOrganizationScope)
  const { deviceTriggers, setSelectedTriggerSensor } = triggerEditor
  const triggerPreview = useTriggerPreview(selectedDeviceId, activeOrganizationScope)
  const { closePreview } = triggerPreview

  const triggerMapBySensor = useMemo(() => {
    const map: Record<string, TriggerListItem> = {}
    for (const trigger of deviceTriggers) map[trigger.sensorId] = trigger
    return map
  }, [deviceTriggers])

  const { connectionLost, telemetryLost, triggerEvents, toastTriggerEvent, resetEvents, reset: resetRealtime } =
    useDashboardRealtime({
      scope: activeOrganizationScope,
      selectedDeviceId,
      sensors: deviceSensors,
      triggers: triggerMapBySensor,
      snapshot,
      mergeSnapshot,
      setLiveData,
      setLatestReading: setLatestDeviceReading,
      setStatuses: setDeviceStatuses,
      setSelectedDevice: setSelectedDeviceId,
    })

  const {
    isStreaming: isDeviceStreaming,
    isSending: isSendingStreamCommand,
    sendingSensorId,
    error: streamControlError,
    isSensorStreaming,
    toggleDevice,
    toggleSensor,
    reset: resetStreamControl,
    clearPending: clearStreamPending,
  } = useStreamControl(selectedDeviceId, sensors, activeOrganizationScope)

  const resetScopedState = useCallback(() => {
    setSelectedDeviceId('')
    setLiveData([])
    setTelemetry([])
    setLatestDeviceReading(null)
    setDeviceSensors([])
    setDeviceStatuses({})
    setDeviceTypes({})
    setDeviceZones({})
    setSnapshots({})
    resetRealtime()
    closePreview()
    setAggregate(null)
    setExecutionEvents([])
    resetStreamControl()
    setHiddenSensors([])
  }, [closePreview, resetRealtime, resetStreamControl])
  const handleInvalidScope = useCallback(() => {
    resetScopedState()
    setSelectedOrganizationScope(null)
  }, [resetScopedState])
  const organizations = useOrganizations(session, selectedOrganizationScope, handleInvalidScope, organizationsVersion)

  const handleDeviceMoved = () => {
    resetScopedState()
    setDevicesVersion((version) => version + 1)
  }

  const handleLocationsChanged = () => {
    void queryClient.invalidateQueries({ queryKey: ['locations'] })
    setDevicesVersion((version) => version + 1)
  }

  const visibleSensors = useMemo(
    () => sensors.filter((sensorId) => !hiddenSensors.includes(sensorId)),
    [sensors, hiddenSensors],
  )
  const alarmSensors = sensors.filter((sensorId) =>
    snapshot[sensorId] !== undefined && limitState(snapshot[sensorId].value, triggerMapBySensor[sensorId]) !== 'ok')
  const lastReadingAt = Object.values(snapshot).reduce<string | undefined>(
    (latest, { at }) => (!latest || new Date(at).getTime() > new Date(latest).getTime() ? at : latest), undefined)

  const showView = (next: View) => {
    setView(next)
    setIsMenuOpen(false)
    window.scrollTo(0, 0)
  }

  const handleToggleSensor = (sensorId: string) =>
    setHiddenSensors((previous) =>
      previous.includes(sensorId) ? previous.filter((id) => id !== sensorId) : [...previous, sensorId])

  const handleDateFilterChange = (period: DateFilterPeriod, startDate?: string, endDate?: string) => {
    setDateFilterPeriod(period)
    setCustomStartDate(startDate)
    setCustomEndDate(endDate)
  }

  const handleSelectDevice = (deviceId: string) => {
    showView('overview')
    if (deviceId === selectedDeviceId) return
    setSelectedDeviceId(deviceId)
    // The overview needs the last hour, which only the live mode loads.
    setDataMode('live')
    setHiddenSensors([])
    closePreview()
    clearStreamPending()
    resetEvents()
  }

  const handleOpenGraph = (sensorId: string) => {
    setHiddenSensors(sensors.filter((id) => id !== sensorId))
    showView('telemetry')
  }

  const handleOpenLimits = (sensorId: string) => {
    setSelectedTriggerSensor(sensorId)
    showView('triggers')
  }

  const handleOrganizationScopeChange = (organizationId: number | null) => {
    if (organizationId === selectedOrganizationScope) return
    resetScopedState()
    setSelectedOrganizationScope(organizationId)
    saveOrganizationScope(organizationId)
  }

  const organizationName = activeOrganizationScope === undefined
    ? t('dash.allOrganizations')
    : organizations.find((organization) => organization.id === activeOrganizationScope)?.name
      ?? t('dash.organizationId', { id: activeOrganizationScope })
  const organizationControl = isAdmin && (
    <OrganizationSelect organizations={organizations} value={selectedOrganizationScope} onChange={handleOrganizationScopeChange} />
  )

  const isEmpty = !isLoading && !error && devices.length === 0
  const isGeneralPage = view === 'settings' || view === 'management' || view === 'zones'
  const isDevicePage = !isGeneralPage && !(isEmpty && view !== 'chat')
  const showsAllToggle = view === 'sensors'

  const headerAction = view === 'telemetry' ? (
    <button
      type="button"
      className="button"
      disabled={visibleSensors.length === 0}
      onClick={() => exportTelemetryCsv({
        deviceId: selectedDeviceId,
        sensors: visibleSensors,
        readings: deviceTelemetry,
        aggregate: dataMode === 'history' ? aggregate : null,
      })}
    >
      {t('chart.export')}
    </button>
  ) : view === 'overview' || view === 'sensors' ? (
    <button type="button" className="button" disabled={!selectedDeviceId || isSendingStreamCommand} onClick={() => { void toggleDevice() }}>
      {isSendingStreamCommand
        ? t('common.sending')
        : isDeviceStreaming
          ? t(showsAllToggle ? 'stream.stopAll' : 'stream.stop')
          : t(showsAllToggle ? 'stream.startAll' : 'stream.start')}
    </button>
  ) : null

  return (
    <div className={isMenuOpen ? 'app menu-open' : 'app'}>
      {toastTriggerEvent && <AlarmToast event={toastTriggerEvent} inert={isMenuOpen} onOpenGraph={handleOpenGraph} />}

      <aside
        className="sidebar"
        {...(isMenuOpen && { role: 'dialog', 'aria-modal': true, 'aria-label': t('device.list') })}
        onKeyDown={(event) => { if (event.key === 'Escape') setIsMenuOpen(false) }}
      >
        <div className="sidebar-brand">
          <LogoMark className="logo" />
          <span className="wordmark"><Wordmark /></span>
          <button ref={menuCloseRef} type="button" className="link menu-close" onClick={() => setIsMenuOpen(false)}>{t('common.close')}</button>
        </div>
        <button type="button" className="sidebar-link" aria-current={view === 'zones' ? 'page' : undefined} onClick={() => showView('zones')}>
          {t('zones.title')}
        </button>
        <DeviceSelector
          devices={devices.filter((deviceId) => locationFilter.matches(deviceZones[deviceId]))}
          locations={deviceLocations}
          filter={farms.length > 0 && devices.length > 0 && <LocationFilter farms={farms} value={locationFilter.filter} onChange={locationFilter.setFilter} />}
          isFiltered={locationFilter.filter !== ''}
          selectedDeviceId={selectedDeviceId}
          isCurrentPage={!isGeneralPage}
          statuses={deviceStatuses}
          alarmCount={alarmSensors.length}
          onChange={handleSelectDevice}
        />
        <div className="sidebar-footer">
          <div className="sidebar-controls">
            {organizationControl && <div className="field"><span>{t('dash.organization')}</span>{organizationControl}</div>}
            <div className="field"><span>{t('common.language')}</span><LanguageSwitcher /></div>
          </div>
          <span className="muted sidebar-organization">{organizationName}</span>
          {isAdmin && (
            <button type="button" className="sidebar-link" aria-current={view === 'management' ? 'page' : undefined} onClick={() => showView('management')}>
              {t('manage.title')}
            </button>
          )}
          <button type="button" className="sidebar-link" aria-current={view === 'settings' ? 'page' : undefined} onClick={() => showView('settings')}>
            {t('settings.title')}
          </button>
          <button type="button" className="sidebar-link" onClick={() => clearSession()}>{t('common.logout')}</button>
        </div>
      </aside>

      <main className="content" inert={isMenuOpen}>
        {view === 'fuzzy' ? (
          <FuzzyTriggerEditor
            key={`${selectedDeviceId}:${fuzzySensor}`}
            deviceId={selectedDeviceId}
            sensorId={fuzzySensor}
            sensors={sensors}
            currentValues={recentValues(snapshot, fuzzySensor)}
            newRuleTarget={triggerEditor.targetTriggerDeviceId || selectedDeviceId}
            onSave={(config) => triggerEditor.saveFuzzyConfig(fuzzySensor, config)}
            onBack={() => showView('triggers')}
          />
        ) : (
          <>
            <header className="page-header">
              {isGeneralPage ? <h1>{t(GENERAL_TITLES[view])}</h1> : isDevicePage && (
                <div>
                  <h1>{selectedDeviceId || t(view === 'chat' ? 'tab.chat' : 'overview.loadingTitle')}</h1>
                  <DeviceStatusLine
                    lastReadingAt={lastReadingAt}
                    isOnline={deviceStatuses[selectedDeviceId] === 'online'}
                    isStreaming={isDeviceStreaming}
                    connectionLost={connectionLost}
                    isLoading={isLoading}
                    enabledCount={view === 'sensors' ? { on: sensors.filter(isSensorStreaming).length, all: sensors.length } : undefined}
                  />
                </div>
              )}
              <button ref={menuButtonRef} type="button" className="button menu-button" onClick={() => setIsMenuOpen(true)}>{t('device.list')}</button>
              {isDevicePage && headerAction && <div className={view === 'overview' ? 'header-action header-action-overview' : 'header-action'}>{headerAction}</div>}
            </header>

            {/* Without devices the sidebar offers no way back to the tabs. */}
            <nav className={isGeneralPage && devices.length > 0 ? 'tabs tabs-mobile-only' : 'tabs'} aria-label={t('tab.aria')}>
              {TABS.filter((tab) => tab !== 'chat' || isAdmin).map((tab) => (
                <button key={tab} type="button" aria-current={view === tab ? 'page' : undefined} onClick={() => showView(tab)}>
                  {t(`tab.${tab}` satisfies TranslationKey)}
                </button>
              ))}
            </nav>

            {view === 'settings' ? (
              <SettingsPage
                account={`${session?.email ?? ''}, ${isAdmin ? t('settings.administrator') : organizationName}`}
                organizationControl={organizationControl}
                onLogout={() => clearSession()}
              />
            ) : view === 'zones' ? (
              <>
                {connectionLost && <ConnectionBanner lastReadingAt={undefined} />}
                <ZonesPanel
                  scope={activeOrganizationScope}
                  organizations={organizations}
                  live={snapshots}
                  statuses={deviceStatuses}
                  isStale={telemetryLost}
                  onOpenDevice={handleSelectDevice}
                  onManage={isAdmin ? () => showView('management') : undefined}
                />
              </>
            ) : view === 'management' && isAdmin ? (
              <ManagementPanel
                onOrganizationsChanged={() => setOrganizationsVersion((version) => version + 1)}
                onDeviceMoved={handleDeviceMoved}
                onLocationsChanged={handleLocationsChanged}
              />
            ) : isEmpty && view !== 'chat' ? (
              <section className="empty-page">
                <h1>{t('empty.title')}</h1>
                <p>{t('empty.text')}</p>
                {isAdmin && <p className="muted">{t('empty.adminHint')}</p>}
                <div className="rule-actions">
                  <button type="button" className="button button-primary" onClick={() => showView('settings')}>{t('empty.openSettings')}</button>
                  {isAdmin && <button type="button" className="button" onClick={() => showView('management')}>{t('manage.title')}</button>}
                </div>
              </section>
            ) : (
              <>
                {connectionLost && view !== 'chat' && <ConnectionBanner lastReadingAt={lastReadingAt} />}
                {error && view !== 'chat' && <p role="alert" className="notice notice-danger">{error}</p>}
                {streamControlError && <p role="alert" className="error-text">{streamControlError}</p>}

                {view === 'overview' && (
                  <>
                    {!telemetryLost && alarmSensors.map((sensorId) => (
                      <AlarmBanner
                        key={sensorId}
                        sensorId={sensorId}
                        value={snapshot[sensorId].value}
                        trigger={triggerMapBySensor[sensorId]}
                        samples={liveSamples[sensorId] ?? []}
                        target={triggerMapBySensor[sensorId].targetDeviceId ?? selectedDeviceId}
                        onOpenGraph={handleOpenGraph}
                      />
                    ))}
                    <OverviewPanel
                      sensors={sensors}
                      snapshot={snapshot}
                      samples={liveSamples}
                      triggers={triggerMapBySensor}
                      isLoading={isLoading}
                      isStale={telemetryLost}
                      onLimits={handleOpenLimits}
                    >
                      <TriggerEventsPanel events={triggerEvents} />
                      <DeviceMetaPanel meta={latestDeviceReading?.meta} type={deviceTypes[selectedDeviceId] ?? 'unknown'} location={deviceLocations[selectedDeviceId]} />
                    </OverviewPanel>
                  </>
                )}

                {view === 'telemetry' && (
                  <TelemetryPanel
                    key={selectedDeviceId}
                    sensors={sensors}
                    visibleSensors={visibleSensors}
                    snapshot={snapshot}
                    telemetry={periodTelemetry}
                    deviceTelemetry={deviceTelemetry}
                    dataMode={dataMode}
                    dateFilterPeriod={dateFilterPeriod}
                    customStartDate={customStartDate}
                    customEndDate={customEndDate}
                    aggregate={aggregate}
                    executionEvents={executionEvents}
                    triggers={triggerMapBySensor}
                    isLoading={isLoading}
                    onChangeMode={setDataMode}
                    onFilterChange={handleDateFilterChange}
                    onToggleSensor={handleToggleSensor}
                  />
                )}

                {view === 'sensors' && (
                  <SensorsPanel
                    sensors={sensors}
                    snapshot={snapshot}
                    triggers={triggerMapBySensor}
                    onTelemetry={handleOpenGraph}
                    onTrigger={handleOpenLimits}
                    onToggleStream={(sensorId) => { void toggleSensor(sensorId) }}
                    isStreaming={isSensorStreaming}
                    sendingSensorId={sendingSensorId}
                  />
                )}

                {view === 'triggers' && (
                  <TriggersPanel
                    deviceId={selectedDeviceId}
                    devices={devices}
                    sensors={sensors}
                    snapshot={snapshot}
                    editor={triggerEditor}
                    onPreview={(sensorId) => { void triggerPreview.openPreview(sensorId, recentValues(snapshot, sensorId)) }}
                    onEditFuzzy={(sensorId) => { setFuzzySensor(sensorId); showView('fuzzy') }}
                  />
                )}

                {view === 'chat' && isAdmin && <AdminChatPanel userEmail={session?.email} />}
              </>
            )}
          </>
        )}
      </main>

      <TriggerPreviewModal deviceId={selectedDeviceId} preview={triggerPreview} triggers={triggerMapBySensor} snapshot={snapshot} />
    </div>
  )
}
