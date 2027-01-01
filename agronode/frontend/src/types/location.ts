import type { Corner } from './map'

export type Zone = { id: number; name: string; /** Missing until an administrator draws it. */ boundary?: Corner[] }
export type Field = { id: number; name: string; zones: Zone[] }
export type Farm = { id: number; organizationId: number; name: string; fields: Field[] }
