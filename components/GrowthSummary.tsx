'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Sprout, ChevronRight } from 'lucide-react'
import type { CheckupReport, GrowthReport } from '@/lib/growth-service'
import { getBeijingTodayStr } from '@/lib/beijing-date'
import { careAgenda } from '@/lib/care-agenda'
import { growthHref, guidanceSummaryForMonth, type GrowthMembership } from '@/lib/growth-timeline'
import { useCareResource } from '@/lib/growth-client'
import { useGrowthVisibility } from './GrowthVisibility'
import { notifyAccessFailure } from './record-composer/composer-context'

export function useGrowth(babyId: string, initial?: GrowthReport | null) {
  const [report, setReport] = useState(initial)
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  const epoch = useRef(0)
  const lastFetchedAt = useRef(0)
  const refresh = useCallback(() => { epoch.current++; setRevision(value => value + 1) }, [])
  const patchMembership = useCallback((patch: Partial<GrowthMembership>) => {
    epoch.current++
    setReport(previous => previous?.babyId === babyId && previous.membership ? { ...previous, membership: { ...previous.membership, ...patch } } : previous)
  }, [babyId])
  useEffect(() => {
    const controller = new AbortController()
    let disposed = false
    const timeout = window.setTimeout(() => controller.abort(), 15000)
    const requestEpoch = ++epoch.current
    const today = getBeijingTodayStr()
    const timer = setInterval(() => { if (getBeijingTodayStr() !== today) refresh() }, 60000)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchedAt.current >= 15_000) refresh()
    }
    window.addEventListener('baby-feed:records-updated', refresh)
    document.addEventListener('visibilitychange', onVisible)
    if (babyId) fetch(`/api/growth?babyId=${encodeURIComponent(babyId)}`, { signal: controller.signal, cache: 'no-store' })
      .then(response => {
        if (!disposed && epoch.current === requestEpoch) notifyAccessFailure(response, babyId)
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then(data => {
        if (data.babyId !== babyId) throw new Error()
        if (!disposed && !controller.signal.aborted && epoch.current === requestEpoch) {
          lastFetchedAt.current = Date.now()
          setReport(data)
          setError(false)
        }
      })
      .catch(() => { if (!disposed && epoch.current === requestEpoch) {
        setReport(previous => previous?.babyId === babyId ? previous : null)
        setError(true)
      } }).finally(() => window.clearTimeout(timeout))
    return () => {
      disposed = true
      window.clearTimeout(timeout)
      controller.abort()
      clearInterval(timer)
      window.removeEventListener('baby-feed:records-updated', refresh)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [babyId, revision, refresh])
  return { report: report?.babyId === babyId ? report : null, error, retry: refresh, patchMembership }
}

export default function GrowthSummary({ babyId }: { babyId: string }) {
  return useGrowthVisibility() ? <DashboardSummary babyId={babyId} /> : null
}

function DashboardSummary({ babyId }: { babyId: string }) {
  const { report, error, retry } = useGrowth(babyId)
  const { data: checkups, error: careError, retry: retryCare } = useCareResource<CheckupReport>(babyId, '/api/checkups')
  if (error && !report) return <button type="button" onClick={retry}>成长计划读取失败 · 重试</button>
  const stage = report?.age && report.age.months < 84
    ? guidanceSummaryForMonth(report.age.months, report.birth, report.today, careError ? undefined : checkups?.profile, undefined, careError ? undefined : checkups?.profileRecorded)
    : undefined
  const agenda = report ? careAgenda(report, checkups) : null
  return <div className="rounded-card border border-sage-200 bg-sage-50 p-3 text-sage-800">
    <Link href={growthHref(babyId)} className="block">
    <div className="flex items-center gap-2 text-xs font-semibold"><Sprout size={16} />本月成长焦点 <span className="ml-auto">查看成长</span><ChevronRight size={14} /></div>
    <p className="mt-2 text-sm font-bold">{stage?.guidanceAvailable ? stage.title : '查看宝宝成长安排'}</p>
    </Link>
    {agenda?.headline && <Link href={`${growthHref(babyId)}#care-agenda`} className="mt-2 flex min-h-10 items-center justify-between gap-2 border-t border-sage-200 pt-2 text-xs leading-5">
      <span className="min-w-0 break-words">{agenda.headline}</span><ChevronRight size={14} className="shrink-0" />
    </Link>}
    {(error || careError) && <div className="mt-2 flex flex-wrap gap-2 text-xs text-foreground-muted">
      {error && <button type="button" onClick={retry}>成长计划更新失败，当前为上次资料 · 重试</button>}
      {careError && <button type="button" onClick={retryCare}>{checkups ? '儿保更新失败，当前为上次资料' : '儿保资料读取失败'} · 重试</button>}
    </div>}
  </div>
}

