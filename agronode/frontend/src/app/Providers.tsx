import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { onSessionChange } from '../features/auth/session'

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }))

  useEffect(() => onSessionChange(() => queryClient.clear()), [queryClient])

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}
