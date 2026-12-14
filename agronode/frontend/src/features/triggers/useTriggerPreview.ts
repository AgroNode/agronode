import { useCallback, useEffect, useRef, useState } from 'react'
import type { EvaluationResult } from '../../entities/trigger/fuzzy'
import { translate } from '../../i18n'
import { evaluateSavedTrigger } from './api'

type PreviewState = {
  open: boolean
  sensorId?: string
  loading: boolean
  result?: EvaluationResult
  error?: string
}

export function useTriggerPreview(deviceId: string, scope: number | undefined) {
  const [preview, setPreview] = useState<PreviewState>({ open: false, loading: false })
  const generation = useRef(0)

  useEffect(() => () => { generation.current += 1 }, [deviceId, scope])

  const closePreview = useCallback(() => {
    generation.current += 1
    setPreview({ open: false, loading: false })
  }, [])

  const openPreview = useCallback(async (sensorId: string, value: number | undefined) => {
    if (!deviceId) return
    const request = ++generation.current
    setPreview({ open: true, sensorId, loading: true })
    try {
      const inputs = value !== undefined ? { [sensorId]: value } : {}
      const result = await evaluateSavedTrigger(deviceId, sensorId, inputs)
      if (request === generation.current) setPreview({ open: true, sensorId, loading: false, result })
    } catch (error) {
      if (request === generation.current) {
        setPreview({
          open: true,
          sensorId,
          loading: false,
          error: error instanceof Error ? error.message : translate('trigger.previewFailed'),
        })
      }
    }
  }, [deviceId])

  return { preview, openPreview, closePreview }
}
