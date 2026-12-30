import { httpClient } from '../../api/httpClient'
import type { DeviceSummary } from '../../types/telemetry'

// Management covers all organizations, whichever one is selected in the dashboard.
const unscoped = { unscoped: true }

export type ManagedOrganization = { id: number; name: string; deviceCount: number; userCount: number }
export type ManagedUser = { id: number; email: string; role: 'admin' | 'organization'; createdAt: string }
export type Lifecycle = 'pending' | 'active' | 'disabled' | 'revoked'
export type ManagedDevice = DeviceSummary & { hardwareId?: string; organizationId?: number; lifecycleStatus?: Lifecycle }
export type IssuedToken = { provisioningToken: string; expiresAt: string }

export async function fetchManagedOrganizations(): Promise<ManagedOrganization[]> {
  return (await httpClient.get<ManagedOrganization[]>('/api/admin/organizations', unscoped)).data
}

export async function createOrganization(name: string): Promise<void> {
  await httpClient.post('/api/admin/organizations', { name }, unscoped)
}

export async function renameOrganization(id: number, name: string): Promise<void> {
  await httpClient.patch(`/api/admin/organizations/${id}`, { name }, unscoped)
}

export async function deleteOrganization(id: number): Promise<void> {
  await httpClient.delete(`/api/admin/organizations/${id}`, unscoped)
}

export async function fetchUsers(organizationId: number): Promise<ManagedUser[]> {
  return (await httpClient.get<ManagedUser[]>(`/api/admin/organizations/${organizationId}/users`, unscoped)).data
}

export async function createUser(organizationId: number, email: string, password: string): Promise<void> {
  await httpClient.post(`/api/admin/organizations/${organizationId}/users`, { email, password }, unscoped)
}

export async function setUserPassword(id: number, password: string): Promise<void> {
  await httpClient.put(`/api/admin/users/${id}/password`, { password }, unscoped)
}

export async function deleteUser(id: number): Promise<void> {
  await httpClient.delete(`/api/admin/users/${id}`, unscoped)
}

const DEVICE_PAGE_SIZE = 100

export async function fetchManagedDevices(): Promise<ManagedDevice[]> {
  const devices: ManagedDevice[] = []
  for (let page = 1; ; page += 1) {
    const { data } = await httpClient.get<ManagedDevice[]>('/api/devices', { ...unscoped, params: { page, limit: DEVICE_PAGE_SIZE } })
    devices.push(...data)
    // The backend puts the last changed device first, so rows would jump after every change.
    if (data.length < DEVICE_PAGE_SIZE) return devices.sort((left, right) => left.deviceId.localeCompare(right.deviceId))
  }
}

export async function moveDevice(deviceId: string, organizationId: number): Promise<void> {
  await httpClient.put(`/api/admin/devices/${encodeURIComponent(deviceId)}/organization`, { organizationId }, unscoped)
}

export async function setDeviceZone(deviceId: string, zoneId: number | null): Promise<void> {
  await httpClient.put(`/api/admin/devices/${encodeURIComponent(deviceId)}/zone`, { zoneId }, unscoped)
}

export type LocationLevel = 'farm' | 'field' | 'zone'
const PARENT_PATH = { farm: 'organizations', field: 'farms', zone: 'fields' }

export async function createLocation(level: LocationLevel, parentId: number, name: string): Promise<void> {
  await httpClient.post(`/api/admin/${PARENT_PATH[level]}/${parentId}/${level}s`, { name }, unscoped)
}

export async function renameLocation(level: LocationLevel, id: number, name: string): Promise<void> {
  await httpClient.patch(`/api/admin/${level}s/${id}`, { name }, unscoped)
}

export async function deleteLocation(level: LocationLevel, id: number): Promise<void> {
  await httpClient.delete(`/api/admin/${level}s/${id}`, unscoped)
}

export async function setDeviceLifecycle(deviceId: string, status: Lifecycle): Promise<void> {
  await httpClient.patch(`/api/devices/${encodeURIComponent(deviceId)}/lifecycle`, { status }, unscoped)
}

export async function issueDeviceToken(organizationId: number, zoneId?: number): Promise<IssuedToken> {
  return (await httpClient.post<IssuedToken>('/api/devices/provisioning-tokens', { organizationId, assetUnitId: zoneId }, unscoped)).data
}
