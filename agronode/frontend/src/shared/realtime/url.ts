export function resolveWebSocketUrl(path: string, token: string, organizationId?: number): string {
  const explicitApiBase = import.meta.env.VITE_API_BASE_URL
  const baseUrl = explicitApiBase
    ? explicitApiBase.replace(/^http/, 'ws')
    : `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.hostname}:8080`
  const url = new URL(path, baseUrl)
  if (token) url.searchParams.set('token', token)
  if (organizationId && organizationId > 0) {
    url.searchParams.set('organizationId', String(organizationId))
  }
  return url.toString()
}
