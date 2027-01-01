export type Zone = { id: number; name: string }
export type Field = { id: number; name: string; zones: Zone[] }
export type Farm = { id: number; organizationId: number; name: string; fields: Field[] }
