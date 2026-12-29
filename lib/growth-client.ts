'use client'

import { useEffect, useRef, useState } from 'react'
import type { GuideReport } from '@/lib/guide-service'
import { notifyAccessFailure } from '@/components/record-composer/composer-context'

const FOCUS_REFETCH_COOLDOWN_MS = 15_000

export function useCareResource<Data extends { babyId: string }>(babyId: string, path: string) {
  const [response, setResponse] = useState<{ url: string; data: Data | null; error: boolean }>()
  const [revision, setRevision] = useState(0)
  const lastFetchedAt = useRef(0)
  const url = `${path}${path.includes('?') ? '&' : '?'}babyId=${encodeURIComponent(babyId)}`
  useEffect(() => {
    const controller = new AbortController()
    let disposed = false
    const timeout = window.setTimeout(() => controller.abort(), 15000)
    const refresh = () => setRevision(value => value + 1)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchedAt.current >= FOCUS_REFETCH_COOLDOWN_MS) {
        refresh()
      }
    }
    window.addEventListener('baby-feed:records-updated', refresh)
    document.addEventListener('visibilitychange', onVisible)
    fetch(url, { cache: 'no-store', signal: controller.signal }).then(async result => {
      if (disposed || notifyAccessFailure(result, babyId)) return
      if (!result.ok) throw new Error()
      const data: Data = await result.json()
      if (data.babyId !== babyId) throw new Error()
      if (!disposed && !controller.signal.aborted) {
        lastFetchedAt.current = Date.now()
        setResponse({ url, data, error: false })
      }
    }).catch(() => {
      if (!disposed) setResponse(previous => ({ url, data: previous?.url === url ? previous.data : null, error: true }))
    }).finally(() => window.clearTimeout(timeout))
    return () => {
      disposed = true
      window.clearTimeout(timeout)
      controller.abort()
      window.removeEventListener('baby-feed:records-updated', refresh)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [url, babyId, revision])
  return { data: response?.url === url ? response.data : undefined, error: response?.url === url && response.error, retry: () => setRevision(value => value + 1) }
}

export function useMonthGuide(babyId: string, current: number | undefined, today: string | undefined, detailMonth?: number) {
  const cache = useRef(new Map<string, { data: GuideReport; revision: number }>())
  const [stateByBaby, setStateByBaby] = useState<{ babyId: string; states: GuideReport['states'] }>({ babyId, states: [] })
  const [revision, setRevision] = useState(0)
  const [errors, setErrors] = useState(new Set<string>())
  const lastFetchedAt = useRef(0)
  const [, render] = useState(0)
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchedAt.current >= FOCUS_REFETCH_COOLDOWN_MS) {
        refresh()
      }
    }
    window.addEventListener('baby-feed:records-updated', refresh)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('baby-feed:records-updated', refresh)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  useEffect(() => {
    if (!today) return
    const controller = new AbortController()
    let disposed = false
    const timeout = window.setTimeout(() => controller.abort(), 15000)
    for (const month of new Set([current, detailMonth])) {
      if (month === undefined) continue
      const key = `${babyId}:${month}:${today}`
      if (cache.current.get(key)?.revision === revision) continue
      setErrors(previous => { const next = new Set(previous); next.delete(key); return next })
      const query = new URLSearchParams({ babyId, month: String(month) })
      fetch(`/api/age-guide?${query}`, { cache: 'no-store', signal: controller.signal }).then(async response => {
        if (disposed || notifyAccessFailure(response, babyId)) return
        if (!response.ok) throw new Error()
        const data: GuideReport = await response.json()
        if (data.babyId !== babyId || data.month !== month) throw new Error()
        if (!disposed && !controller.signal.aborted) {
          lastFetchedAt.current = Date.now()
          cache.current.set(key, { data, revision })
          setStateByBaby({ babyId, states: data.states })
          render(value => value + 1)
        }
      }).catch(() => {
        if (!disposed) setErrors(previous => new Set(previous).add(key))
      })
    }
    return () => { disposed = true; window.clearTimeout(timeout); controller.abort() }
  }, [babyId, current, detailMonth, today, revision])
  const key = (month?: number) => `${babyId}:${month}:${today}`
  return {
    current: cache.current.get(key(current))?.data, detail: cache.current.get(key(detailMonth))?.data,
    states: stateByBaby.babyId === babyId ? stateByBaby.states : [],
    currentError: errors.has(key(current)), detailError: errors.has(key(detailMonth)), retry: () => setRevision(value => value + 1),
  }
}
