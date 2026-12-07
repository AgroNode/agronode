export function organizationsQueryKey(
  email: string,
  role: string,
  organizationId: number,
  scope: number | null,
) {
  return ['organizations', email, role, organizationId, scope] as const
}
