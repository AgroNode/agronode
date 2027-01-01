import { isAxiosError } from 'axios'
import { useState } from 'react'
import { useI18n, type TranslationKey } from '../../i18n'

/** Runs one change at a time and keeps its error. `conflict` explains what a 409 response means here. */
export function useAction() {
  const { t } = useI18n()
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(action: () => Promise<void>, conflict: TranslationKey = 'manage.failed'): Promise<boolean> {
    if (isBusy) return false
    setIsBusy(true)
    setError('')
    try {
      await action()
      return true
    } catch (cause) {
      const status = isAxiosError(cause) ? cause.response?.status : undefined
      setError(t(status === 409 ? conflict : status === 400 ? 'manage.invalid' : 'manage.failed'))
      return false
    } finally {
      setIsBusy(false)
    }
  }

  return { isBusy, error, run }
}
