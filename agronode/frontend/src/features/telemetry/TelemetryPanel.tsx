import { lazy, Suspense } from 'react'
import type { TelemetryAggregate, TelemetryReading, TriggerExecutionEvent, TriggerListItem } from '../../types/telemetry'
import { useI18n } from '../../i18n'
import { formatSensorLabel, getSensorUnit, SensorCard, SensorVisibilitySelector } from '../sensors'
import { DataModeSelector } from './DataModeSelector'
import { DateFilter } from './DateFilter'
import type { DateFilterPeriod } from './api'

const TelemetryLineChart = lazy(() =>
  import('../../charts/TelemetryLineChart').then((module) => ({
    default: module.TelemetryLineChart,
  })),
)

type Props = {
  selectedDeviceId: string
  selectedTelemetrySensor: string
  availableSensors: string[]
  visibleSensors: string[]
  latestSensors: Record<string, number> | null
  telemetry: TelemetryReading[]
  deviceTelemetry: TelemetryReading[]
  dataMode: 'live' | 'history'
  dateFilterPeriod: DateFilterPeriod
  aggregate: TelemetryAggregate | null
  executionEvents: TriggerExecutionEvent[]
  deviceTriggers: TriggerListItem[]
  onChangeMode: (mode: 'live' | 'history') => void
  onSelectSensor: (sensorId: string) => void
  onFilterChange: (period: DateFilterPeriod, startDate?: string, endDate?: string) => void
  onToggleSensor: (sensorId: string) => void
}

export function TelemetryPanel({
  selectedDeviceId,
  selectedTelemetrySensor,
  availableSensors,
  visibleSensors,
  latestSensors,
  telemetry,
  deviceTelemetry,
  dataMode,
  dateFilterPeriod,
  aggregate,
  executionEvents,
  deviceTriggers,
  onChangeMode,
  onSelectSensor,
  onFilterChange,
  onToggleSensor,
}: Props) {
  const { t } = useI18n()
  const originalDeviceData = telemetry.filter((reading) => reading.deviceId === selectedDeviceId)
  const isDownsampled = dataMode === 'history' && originalDeviceData.length > 100 && deviceTelemetry.length < originalDeviceData.length

  return (
    <section className="dashboard-tab-panel">
      <DataModeSelector mode={dataMode} onChange={onChangeMode} />

      {selectedDeviceId && (
        <section className="dashboard-card dashboard-card-soft telemetry-sensor-filter">
          <label className="trigger-field">
            <span>{t('telemetry.filterBySensor')}</span>
            <select value={selectedTelemetrySensor} onChange={(event) => onSelectSensor(event.target.value)}>
              <option value="all">{t('telemetry.allSensors')}</option>
              {availableSensors.map((sensorKey) => (
                <option key={sensorKey} value={sensorKey}>{formatSensorLabel(sensorKey)}</option>
              ))}
            </select>
          </label>
        </section>
      )}

      {selectedDeviceId && dataMode === 'history' && (
        <DateFilter onFilterChange={onFilterChange} selectedPeriod={dateFilterPeriod} />
      )}

      {dataMode === 'live' && <div className="dashboard-banner dashboard-banner-live">{t('telemetry.liveBanner')}</div>}

      {isDownsampled && (
        <div className="dashboard-banner dashboard-banner-warning">
          {t('telemetry.downsampled', { shown: deviceTelemetry.length, total: originalDeviceData.length })}
        </div>
      )}

      <SensorVisibilitySelector sensors={availableSensors} selectedSensors={visibleSensors} onToggleSensor={onToggleSensor} />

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
        <Suspense fallback={<div className="dashboard-loading-chart">{t('dash.loadingChart')}</div>}>
          <TelemetryLineChart
            data={deviceTelemetry}
            statsData={dataMode === 'history' ? originalDeviceData : undefined}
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
  )
}
