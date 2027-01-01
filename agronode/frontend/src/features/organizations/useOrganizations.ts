import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { loadOrganizationScope, saveOrganizationScope, type SessionInfo } from '../auth'
import type { OrganizationSummary } from '../../types/organization'
import { fetchOrganizations } from './api'
import { organizationsQueryKey } from './queryKey'

export function useOrganizations(
  session: SessionInfo | null,
  selectedScope: number | null,
  onInvalidScope: (scope: null) => void,
  /** Changing it loads the list again. */
  version: number,
): OrganizationSummary[] {
  const queryClient = useQueryClient()
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([])

  useEffect(() => {
    if (!session) return
    if (session.role === 'organization' && session.organizationId) {
      if (loadOrganizationScope() !== session.organizationId) {
        saveOrganizationScope(session.organizationId)
      }
    }

    let active = true
    const queryKey = organizationsQueryKey(session.email, session.role, session.organizationId, selectedScope)

    async function loadOrganizations() {
      try {
        const items = await queryClient.fetchQuery({ queryKey, queryFn: fetchOrganizations })
        if (!active) return
        setOrganizations(items)
        if (session?.role === 'admin' && selectedScope !== null && !items.some((organization) => organization.id === selectedScope)) {
          onInvalidScope(null)
          saveOrganizationScope(null)
        }
      } catch {
        if (active) {
          console.warn('Failed to load organizations')
          setOrganizations([])
        }
      }
    }

    void loadOrganizations()
    return () => { active = false }
  }, [queryClient, session, selectedScope, onInvalidScope, version])

  return organizations
}
