import axios from 'axios'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { EvaluationResult } from '../../entities/trigger/fuzzy'
import { translate } from '../../i18n'
import { evaluateSavedTrigger } from './api'

type PreviewState = {
  sensorId: string
  loading: boolean
  /** Missing when the trigger has only plain limits. */
  result?: EvaluationResult
  error?: string
}

function isMissingFuzzyConfig(error: unknown): boolean {
  return axios.isAxiosError<{ error?: string }>(error) &&
    error.response?.data?.error === 'trigger does not contain fuzzyConfig'
}

export function useTriggerPreview(deviceId: string, scope: number | undefined) {
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const generation = useRef(0)

  useEffect(() => () => { generation.current += 1 }, [deviceId, scope])

  const closePreview = useCallback(() => {
    generation.current += 1
    setPreview(null)
  }, [])

  const openPreview = useCallback(async (sensorId: string, inputs: Record<string, number>) => {
    if (!deviceId) return
    const request = ++generation.current
    setPreview({ sensorId, loading: true })
    try {
      const result = await evaluateSavedTrigger(deviceId, sensorId, inputs)
      if (request === generation.current) setPreview({ sensorId, loading: false, result })
    } catch (error) {
      if (request !== generation.current) return
      setPreview({
        sensorId,
        loading: false,
        error: isMissingFuzzyConfig(error) ? undefined : translate('preview.failed'),
      })
    }
  }, [deviceId])

  return { preview, openPreview, closePreview }
}
