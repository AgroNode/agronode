import { useRelativeTime } from './useRelativeTime'

export function RelativeTime({ timestamp }: { timestamp: string }) {
  return <time dateTime={timestamp}>{useRelativeTime(timestamp)}</time>
}
