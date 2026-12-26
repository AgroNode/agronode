import { formatClock } from '../features/triggers'
import { useI18n } from '../i18n'
import { useRelativeTime } from './useRelativeTime'

type Props = {
  lastReadingAt: string | undefined
  isOnline: boolean
  isStreaming: boolean
  connectionLost: boolean
  isLoading: boolean
  /** How many sensors are switched on; replaces the time of the last reading. */
  enabledCount?: { on: number; all: number }
}

export function DeviceStatusLine({ lastReadingAt, isOnline, isStreaming, connectionLost, isLoading, enabledCount }: Props) {
  const { t, locale } = useI18n()
  const ago = useRelativeTime(lastReadingAt)

  let text: string
  if (!lastReadingAt) text = isLoading ? t('overview.connecting') : t('status.noReading')
  else if (connectionLost) text = t('status.lastAt', { time: formatClock(lastReadingAt, locale) })
  else if (!isStreaming) text = t('status.stopped')
  else if (!isOnline) text = t('status.last', { ago })
  else if (enabledCount && enabledCount.all > 0) text = t('status.liveCount', enabledCount)
  else text = t('status.live', { ago })

  return <p className="muted">{text}</p>
}
