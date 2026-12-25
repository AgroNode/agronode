import { lazy, Suspense, useState } from 'react'
import { useI18n } from '../../i18n'
import type { TelemetryAggregate, TelemetryReading, TriggerExecutionEvent, TriggerListItem } from '../../types/telemetry'
import { SensorVisibilitySelector } from '../sensors/SensorVisibilitySelector'
import type { DateFilterPeriod } from './api'
import { DataModeSelector, type PeriodChoice } from './DataModeSelector'
import { DateFilter } from './DateFilter'
import type { SensorSnapshot } from './readings'

const TelemetryLineChart = lazy(() =>
  import('../../charts/TelemetryLineChart').then((module) => ({ default: module.TelemetryLineChart })),
)

type Props = {
  sensors: string[]
  visibleSensors: string[]
  snapshot: SensorSnapshot
  /** Every reading of the period, for exact statistics. */
  telemetry: TelemetryReading[]
  /** The readings drawn on the graph, possibly thinned out. */
  deviceTelemetry: TelemetryReading[]
  dataMode: 'live' | 'history'
  dateFilterPeriod: DateFilterPeriod
  customStartDate: string | undefined
  customEndDate: string | undefined
  aggregate: TelemetryAggregate | null
  executionEvents: TriggerExecutionEvent[]
  triggers: Record<string, TriggerListItem>
  isLoading: boolean
  onChangeMode: (mode: 'live' | 'history') => void
  onFilterChange: (period: DateFilterPeriod, startDate?: string, endDate?: string) => void
  onToggleSensor: (sensorId: string) => void
}

export function TelemetryPanel({
  sensors, visibleSensors, snapshot, telemetry, deviceTelemetry, dataMode, dateFilterPeriod,
  customStartDate, customEndDate, aggregate, executionEvents, triggers, isLoading, onChangeMode, onFilterChange, onToggleSensor,
}: Props) {
  const { t } = useI18n()
  const shown: PeriodChoice = dataMode === 'live' ? 'live' : dateFilterPeriod || 'hour'
  const [choosingDates, setChoosingDates] = useState(shown === 'custom')

  const handlePeriod = (choice: PeriodChoice) => {
    setChoosingDates(choice === 'custom')
    if (choice === 'live') onChangeMode('live')
    else if (choice !== 'custom') {
      onFilterChange(choice)
      onChangeMode('history')
    }
  }

  const isHistory = dataMode === 'history'
  const isAveraged = isHistory && (aggregate?.buckets.length ?? 0) > 0
  const isThinned = isHistory && !isAveraged && deviceTelemetry.length < telemetry.length

  return (
    <section className="telemetry">
      <div className="telemetry-controls">
        <DataModeSelector value={choosingDates ? 'custom' : shown} onChange={handlePeriod} />
        <SensorVisibilitySelector sensors={sensors} selectedSensors={visibleSensors} onToggleSensor={onToggleSensor} />
      </div>

      {choosingDates && (
        <DateFilter
          startDate={customStartDate}
          endDate={customEndDate}
          onApply={(start, end) => { onFilterChange('custom', start, end); onChangeMode('history') }}
          onReset={() => handlePeriod('live')}
        />
      )}
      {isAveraged && <p className="muted">{t('telemetry.averaged')}</p>}
      {isThinned && (
        <p className="muted">{t('telemetry.downsampled', { shown: deviceTelemetry.length, total: telemetry.length })}</p>
      )}

      {visibleSensors.length === 0 ? <p className="empty">{t('chart.noSensors')}</p> : (
        <Suspense fallback={<p role="status" className="empty">{t('dash.loadingChart')}</p>}>
          <TelemetryLineChart
            // A new period starts without the previous zoom.
            key={shown === 'custom' ? `${customStartDate}/${customEndDate}` : shown}
            data={deviceTelemetry}
            statsData={isHistory ? telemetry : deviceTelemetry}
            isHistory={isHistory}
            aggregate={isHistory ? aggregate : null}
            triggers={triggers}
            triggerEvents={isHistory ? executionEvents : []}
            currentValues={shown === 'custom' ? {} : snapshot}
            sensors={visibleSensors}
            isLoading={isLoading}
          />
        </Suspense>
      )}
    </section>
  )
}
