import { useEffect, useState } from 'react'
import { useI18n, type TranslationKey } from '../i18n'

const STEPS: [limitSeconds: number, unitSeconds: number, key: TranslationKey][] = [
  [60, 1, 'time.secondsAgo'],
  [3600, 60, 'time.minutesAgo'],
  [48 * 3600, 3600, 'time.hoursAgo'],
  [Infinity, 86400, 'time.daysAgo'],
]

export function useRelativeTime(timestamp: string | undefined): string {
  const { t } = useI18n()
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const time = timestamp ? new Date(timestamp).getTime() : NaN
  if (Number.isNaN(time)) return ''
  const seconds = Math.max(0, Math.floor((now - time) / 1000))
  const [, unit, key] = STEPS.find(([limit]) => seconds < limit)!
  return t(key, { n: Math.floor(seconds / unit) })
}
