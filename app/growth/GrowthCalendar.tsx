'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Bell, ChevronDown, ChevronRight, ChevronsUp, CircleAlert, FolderOpen } from 'lucide-react'
import { useGrowth } from '@/components/GrowthSummary'
import { useRecordComposer } from '@/components/RecordComposerProvider'
import { notifyAccessFailure } from '@/components/record-composer/composer-context'
import { invalidateRecordRelatedCaches } from '@/lib/cache-helpers'
import { getBeijingNow } from '@/lib/time'
import { careAgenda } from '@/lib/care-agenda'
import type { CheckupReport, GrowthReport } from '@/lib/growth-service'
import type { ObservationReport } from '@/lib/milestones'
import type { PreloadedBaby } from '@/lib/server-babies'
import {
  buildGrowthTimeline, clampMonth, compatibleGuide, correctedAge, growthAlertPatch, growthHref, legacyGrowthMonth,
  monthRailLabel, normalizeGrowthQuery, resolveGrowthHash, visibleTimelineMonths,
  type DrawerTarget, type LegacyGrowthTopic, type TimelineMonth,
} from '@/lib/growth-timeline'
import GrowthDrawers from './GrowthDrawers'
import GrowthStatsToolbar from './GrowthStatsToolbar'
import TimelineMonthCard from './TimelineMonthCard'
import { summarizeMonthEvents } from '@/lib/growth-event-summary'
import { useCareResource, useMonthGuide } from '@/lib/growth-client'
import { button, type Compose, type Save } from './growth-ui'
import { scrollBehavior, useMonthScroll, type MonthScrollRequest } from './useMonthScroll'

function MonthRail({ nodes, selected, current, today, away, toolbarAway, focus, goToolbar }: {
  nodes: TimelineMonth[]; selected: number; current: number; today: string; away: boolean; toolbarAway: boolean; focus: (month: number) => void; goToolbar: () => void
}) {
  const rail = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const container = rail.current
    const active = container?.querySelector<HTMLElement>(`[data-month="${selected}"]`)
    if (container && active) container.scrollTo({ left: active.offsetLeft - container.clientWidth / 2 + active.clientWidth / 2, behavior: scrollBehavior() })
  }, [selected, nodes.length, toolbarAway, away])
  return <nav id="growth-month-rail" aria-label="成长月龄导航" className="sticky top-0 z-20 -mx-3 flex min-w-0 items-center gap-1.5 border-b border-border-soft bg-[color:var(--surface-glass)] px-3 py-2 shadow-card backdrop-blur-xl sm:mx-0 sm:rounded-2xl md:top-14">
    {toolbarAway && <button type="button" aria-label="返回统计导航与成长档案" title="返回统计导航与成长档案"
      className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-foreground-soft"
      onClick={goToolbar}><ChevronsUp size={18} /></button>}
    <div ref={rail} className="mobile-scroll-row relative flex min-w-0 flex-1 gap-1.5 overflow-x-auto" aria-label="选择月龄">
      {nodes.map(node => {
        const status = summarizeMonthEvents(node, today, current)
        const activeStyle = node.month === current
          ? selected === current ? 'bg-brand-600 text-white' : 'border border-brand-400 bg-brand-50 text-brand-700'
          : selected === node.month ? 'bg-sage-700 text-white' : 'bg-surface-muted text-foreground-soft'
        const description = [monthRailLabel(node.month), ...status.attention, ...status.recorded, ...status.reference].join('，')
        return <button data-month={node.month} key={node.month} aria-pressed={selected === node.month} aria-current={node.month === current ? 'date' : undefined} aria-label={description}
          onClick={() => focus(node.month)}
          className={`flex min-h-10 min-w-[3rem] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-xs font-semibold ${activeStyle}`}>
          {monthRailLabel(node.month)}
          <span className="flex h-1.5 gap-0.5" aria-hidden="true">
            {status.hasAttention && <span className="size-1.5 rounded-full bg-amber-400" />}
            {status.hasRecorded && <span className="size-1.5 rounded-full bg-sage-400" />}
            {status.hasMilestones && <span className="size-1.5 rounded-full bg-plum-400" />}
          </span>
        </button>
      })}
    </div>
    {(current >= 0 && current <= 83 && (selected !== current || away)) && <button className="min-h-10 shrink-0 rounded-full border border-brand-200 bg-brand-50 px-2.5 text-xs font-bold text-brand-700" onClick={() => focus(current)}>回本月</button>}
  </nav>
}

export default function GrowthCalendar({ babies, babyId, initial, start, legacyTopic }: {
  babies: PreloadedBaby[]; babyId: string; initial: GrowthReport | null; start?: number; legacyTopic?: LegacyGrowthTopic
}) {
  const router = useRouter()
  const { report, retry, error, patchMembership } = useGrowth(babyId, initial)
  const checkups = useCareResource<CheckupReport>(babyId, '/api/checkups')
  const observations = useCareResource<ObservationReport>(babyId, '/api/milestones')
  const [anchorMonth, choose] = useState(start)
  const [scrollRequest, setScrollRequest] = useState<MonthScrollRequest>()
  const serial = useRef(0)
  const [drawer, setDrawer] = useState<DrawerTarget>()
  const [resolved, setResolved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; tone: 'success' | 'error' } | null>(null)
  const saving = useRef(false)
  const { openComposer } = useRecordComposer()
  const current = clampMonth(report?.age?.months ?? 0)
  const viewVersion = useRef(0)
  useLayoutEffect(() => () => { viewVersion.current++ }, [babyId])
  const open = useCallback((target: DrawerTarget) => { viewVersion.current++; setNotice(null); setDrawer(target) }, [])
  const close = useCallback(() => { viewVersion.current++; setDrawer(undefined); setNotice(null) }, [])
  useEffect(() => {
    if (!notice || notice.tone !== 'success') return
    const timer = window.setTimeout(() => setNotice(null), 3000)
    return () => window.clearTimeout(timer)
  }, [notice])
  const onApplied = useCallback((request: MonthScrollRequest) => { if (request.drawer) open(request.drawer) }, [open])
  const { active, away, toolbarAway, goToolbar } = useMonthScroll({ request: scrollRequest, current, enabled: resolved && !!report, paused: !!drawer, onApplied })
  const selected = active ?? anchorMonth ?? current
  const guide = useMonthGuide(babyId, report ? current : undefined, report?.today, drawer?.kind === 'month' ? drawer.month : undefined)
  const { current: currentGuide, detail: detailGuide, states: guideStates } = guide
  const nodes = useMemo(() => report ? buildGrowthTimeline(report, checkups.data, observations.data, guideStates, [currentGuide, detailGuide], !checkups.error) : [],
    [report, checkups.data, checkups.error, observations.data, guideStates, currentGuide, detailGuide])
  const visible = useMemo(() => visibleTimelineMonths(nodes, current, anchorMonth), [nodes, current, anchorMonth])
  const focus = useCallback((value: number, instant = false, targetDrawer?: DrawerTarget) => {
    const target = clampMonth(value)
    choose(target)
    setResolved(true)
    setScrollRequest({ month: target, serial: ++serial.current, instant, drawer: targetDrawer })
  }, [])
  const compose: Compose = (type, patch) => {
    close()
    const version = viewVersion.current
    window.requestAnimationFrame(() => {
      if (version === viewVersion.current) openComposer(type, { patch: { editingRecordId: null, eventTime: getBeijingNow(), notes: '', ...patch } })
    })
  }
  const dataReady = checkups.data !== undefined && observations.data !== undefined && (guide.current !== undefined || guide.currentError)
  useEffect(() => {
    if (!report || resolved) return
    if (!dataReady) return
    const link = resolveGrowthHash(nodes, window.location.hash)
    if (window.location.hash === '#care-agenda') focus(current, true, { kind: 'attention' })
    else if (link) focus(link.month, true, link.drawer)
    else focus(start ?? legacyGrowthMonth(nodes, current, legacyTopic) ?? current, true)
  }, [report, resolved, nodes, start, legacyTopic, current, focus, dataReady])
  useEffect(() => {
    if (!report || !resolved) return
    const url = growthHref(babyId, anchorMonth ?? current)
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== url) window.history.replaceState(null, '', url)
  }, [babyId, anchorMonth, current, resolved, report])
  useEffect(() => {
    const handleHistory = () => {
      const query = Object.fromEntries(new URLSearchParams(window.location.search))
      if (query.babyId && query.babyId !== babyId) return
      if (window.location.pathname !== '/growth' && (window.location.pathname !== '/stats' || query.tab !== 'growth')) return
      const normalized = normalizeGrowthQuery(query)
      const link = resolveGrowthHash(nodes, window.location.hash)
      if (link) { close(); focus(link.month, true, link.drawer) }
      else {
        focus(normalized.month ?? legacyGrowthMonth(nodes, current, normalized.topic) ?? current)
        close()
      }
    }
    window.addEventListener('popstate', handleHistory)
    return () => window.removeEventListener('popstate', handleHistory)
  }, [babyId, nodes, current, focus, close])
  const save: Save = async (body, path = '/api/growth', onConflict) => {
    if (saving.current) return false
    const version = viewVersion.current
    saving.current = true
    setBusy(true)
    try {
      const response = await fetch(`${path}?babyId=${encodeURIComponent(babyId)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      if (response.status === 409 && version === viewVersion.current) {
        if (onConflict) onConflict()
        else retry()
      }
      if (response.status === 401) notifyAccessFailure(response, babyId)
      if (response.status === 403 || response.status === 404) retry()
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null
        throw new Error(result?.error || '操作失败')
      }
      if (path === '/api/growth' && body.action === 'alerts') patchMembership(growthAlertPatch(body))
      invalidateRecordRelatedCaches(babyId)
      window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      if (version !== viewVersion.current) return false
      setNotice({ text: '已保存', tone: 'success' })
      return true
    } catch (exception) {
      if (version === viewVersion.current) setNotice({ text: exception instanceof Error ? exception.message : '操作失败，请重试', tone: 'error' })
      return false
    } finally { saving.current = false; setBusy(false) }
  }
  if (!report) return <div className="mx-auto max-w-4xl space-y-4 px-3 py-4 sm:px-4">
    <GrowthStatsToolbar babyId={babyId} />
    <div className="p-8 text-center">{error ? <button className={button} onClick={retry}>成长计划加载失败 · 重试</button> : '正在整理成长记录…'}</div>
  </div>
  const edit = report.membership?.role === 'EDITOR' || report.membership?.role === 'OWNER'
  const corrected = correctedAge(report, checkups.data?.profile)
  const agenda = careAgenda(report, checkups.data)
  const growthBabies = babies.filter(baby => baby.growthEnabled !== false)
  const currentBaby = babies.find(baby => baby.id === babyId)
  return <div className="max-w-4xl mx-auto px-3 sm:px-4 py-4 pb-24 space-y-4 text-sm leading-relaxed text-foreground">
    <GrowthStatsToolbar babyId={babyId}>
      <div className="flex min-w-0 items-center justify-between gap-2 pb-1">
        <div className="min-w-0 flex-1">
          <h1 className="sr-only">成长</h1>
          <div className="flex items-center gap-1.5">
            {growthBabies.length > 1 ? (
              <label className="relative -my-1 inline-flex min-h-11 max-w-full items-center gap-1 rounded-lg text-base font-bold text-foreground focus-within:ring-2 focus-within:ring-brand-500">
                <span aria-hidden className="min-w-0 truncate">{currentBaby?.name ?? '选择宝宝'}</span>
                <ChevronDown aria-hidden size={16} className="shrink-0 text-foreground-muted" />
                <select aria-label="切换宝宝" value={babyId} className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  onChange={event => router.replace(growthHref(event.target.value), { scroll: false })}>
                  {growthBabies.map(baby => <option key={baby.id} value={baby.id}>{baby.name}</option>)}
                </select>
              </label>
            ) : (
              <span className="truncate text-base font-bold text-foreground">{currentBaby?.name ?? '宝宝'}</span>
            )}
            {report.membership?.role === 'VIEWER' && (
              <span className="shrink-0 rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-medium text-foreground-muted">只读</span>
            )}
          </div>
          <p className="break-words text-xs leading-5 text-foreground-muted">{report.age ? `满 ${report.age.months} 个月 ${report.age.days} 天` : '请核对出生日期'}</p>
          {checkups.data?.profile.premature && report.age && report.age.months < 24 && <p className="break-words text-[11px] leading-4 text-sage-700">
            {corrected ? `矫正 ${corrected.months} 个月 ${corrected.days} 天` : '早产 · 矫正月龄待核对'}
          </p>}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button className="flex min-h-11 items-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-xs font-semibold text-sage-700 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:px-2"
            onClick={() => open({ kind: 'toolbox' })} aria-label="成长档案" title="成长档案" aria-haspopup="dialog"><FolderOpen size={18} aria-hidden />成长档案</button>
          <button className="flex size-11 items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            onClick={() => open({ kind: 'reminders' })} aria-label="成长提醒设置" title="成长提醒设置" aria-haspopup="dialog"><Bell size={19} aria-hidden /></button>
        </div>
      </div>
    </GrowthStatsToolbar>
    <MonthRail {...{ nodes, selected, away, toolbarAway, focus, goToolbar }} current={report.age?.months ?? -1} today={report.today} />
    {agenda.headline && <aside className="flex min-w-0 items-center gap-2 rounded-xl border border-border-soft bg-surface px-3 py-1.5">
      <CircleAlert size={18} className="shrink-0 text-sage-700" />
      <div className="min-w-0 flex-1">
        <h2 className="text-xs font-bold">近期安排与核对</h2>
        <p className="line-clamp-2 break-words text-xs leading-5 text-foreground-soft">{agenda.headline}</p>
      </div>
      <button className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl px-1 text-xs font-semibold text-sage-700" onClick={() => open({ kind: 'attention' })}>全部查看 <ChevronRight size={14} /></button>
    </aside>}
    {checkups.error && <button className={button} onClick={checkups.retry}>{checkups.data ? '儿保更新失败，当前为上次资料' : '儿保读取失败'} · 重试</button>}
    {observations.error && <button className={button} onClick={observations.retry}>{observations.data ? '发育记录更新失败，当前为上次资料' : '发育记录读取失败'} · 重试</button>}
    {guide.currentError && <button className={button} onClick={guide.retry}>{guide.current ? '本月指南更新失败，当前为上次资料' : '本月近期记录读取失败'} · 重试</button>}
    {error && <button className={button} onClick={retry}>成长计划更新失败，当前为上次资料 · 重试</button>}
    {!drawer && notice && (
      <p
        role={notice.tone === 'error' ? 'alert' : 'status'}
        className={`rounded-xl border p-3 text-xs font-medium ${
          notice.tone === 'error'
            ? 'border-red-200 bg-red-50 text-red-700'
            : 'border-sage-200 bg-sage-50 text-sage-800'
        }`}
      >
        {notice.text}
      </p>
    )}
    <fieldset id="growth-month-timeline" disabled={busy} className="ml-1 min-w-0 space-y-3 border-l-2 border-border-strong pl-4">
      {visible.map(node => <TimelineMonthCard key={node.month} {...{ node, report, edit, open }}
        profileUnknown={checkups.data?.profileRecorded === false && node.month < 24}
        current={report.age?.months ?? -1} selected={node.month === selected} guide={node.month === current ? guide.current : undefined} />)}
    </fieldset>
    {drawer && (() => {
      const fallbackError = error ? '成长计划更新失败，当前为上次资料' : checkups.error && checkups.data ? '儿保更新失败，当前为上次资料' : ''
      const drawerNotice = notice?.text ?? fallbackError
      const drawerNoticeTone = notice?.tone ?? (fallbackError ? 'error' : 'info')
      const resolvedGuide = compatibleGuide(guide.detail, checkups.data?.profile, report.birth, checkups.data?.profileRecorded)
      return <GrowthDrawers key={`${drawer.kind}:${'id' in drawer ? drawer.id : ''}`} {...{ drawer, report, edit, save, compose, close, busy, nodes, focus }}
        notice={drawerNotice}
        noticeTone={drawerNoticeTone}
        checkups={checkups.data} observations={observations.data} states={guide.states} month={selected}
        guide={resolvedGuide} guideError={guide.detailError || (!!guide.detail && !resolvedGuide)} retryGuide={guide.retry} openMonth={value => open({ kind: 'month', month: clampMonth(value) })} />
    })()}
  </div>
}
