'use client'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import {
  formatBeijingTime,
  getBeijingToday,
  extractDateStr,
  calculateBeijingAge,
  formatDurationChinese,
} from '@/lib/time'
import { type ActiveOngoingSleep, type SleepCycleDay } from '@/lib/sleep-trend'
import { summarizeDayMetrics, type HealthMetricRecord } from '@/lib/daily-metrics'
import type { PrimaryToothCode } from '@/lib/tooth-eruptions'
import { invalidateRequestCache } from '@/lib/client-request-cache'
import Link from 'next/link'
import GrowthSummary from './GrowthSummary'
import BabyAccessBoundary from './BabyAccessBoundary'
import { notifyAccessFailure } from './record-composer/composer-context'
import { DAY_MS, getBeijingDateStartMs, shiftBeijingDate } from '@/lib/beijing-date'
import { statsHref } from '@/lib/stats-navigation'
import {
  Baby as BabyIcon,
  PlusCircle,
  Droplets,
  Milk,
  Pill,
  Scale,
  Thermometer,
  ChevronRight,
  Ruler,
  ClipboardList,
  Moon,
  Clock,
  Utensils,
  SlidersHorizontal,
} from 'lucide-react'
import { getRecordIcon, getRecordTitle } from '@/lib/record-display'
import type { DisplayRecord } from '@/lib/record-display'
import { useRecordComposer } from '@/components/RecordComposerProvider'
import { getQuickRecordMeta, type RecordTypeMeta } from '@/components/record-composer/record-types'
import { DEFAULT_QUICK_RECORD_KEYS, type QuickRecordKey } from '@/lib/quick-records'

interface Baby {
  id: string
  growthEnabled?: boolean
  role?: 'OWNER' | 'EDITOR' | 'VIEWER'
  name: string
  birthDate: string
  gender: string
}

interface FeedingRecord {
  id: string
  type: string
  startTime: string
  leftBreastDuration?: number | null
  rightBreastDuration?: number | null
  breastMilkAmount?: number | null
  formulaAmount?: number | null
  solidFoodName?: string | null
  solidFoodAmount?: string | null
  adGiven?: boolean | null
  notes?: string | null
  recordType: 'feeding'
}

interface HealthRecord {
  id: string
  type: string
  recordedAt: string
  weight?: number | null
  height?: number | null
  temperature?: number | null
  medicationName?: string | null
  medicationDose?: string | null
  vaccineName?: string | null
  vaccineManufacturer?: string | null
  vaccineDoseNumber?: number | null
  vaccineTotalDoses?: number | null
  diaperType?: string | null
  diaperStatus?: string | null
  adGiven?: boolean | null
  vitaminDGiven?: boolean | null
  customName?: string | null
  sleepStartTime?: string | null
  sleepEndTime?: string | null
  sleepQuality?: string | null
  toothEruptions?: { toothCode: PrimaryToothCode }[]
  notes?: string | null
  recordType: 'health'
}

interface DailyStats {
  bottleCount: number
  measuredBottleCount: number
  milkMl: number | null
  breastFeedingCount: number
  totalBreastDuration: number
  breastBottleCount: number
  totalBreastMilkAmount: number
  formulaCount: number
  totalFormulaAmount: number
  solidFoodCount: number
  adGiven: boolean
  vitaminDGiven: boolean
  weight?: number
  height?: number
  temperature?: number
  peeCount: number
  poopCount: number
  sleepDurationMinutes: number
  nightSleepMinutes: number
  daytimeSleepMinutes: number
  sleepCount: number
  ongoingSleep: ActiveOngoingSleep | null
  lastFeedingTime: string | null
}

interface DashboardMemo {
  id: string
  title: string
  content: string | null
  scheduledAt: string
  completed: boolean
  completedAt: string | null
}

interface Props {
  selectedBabyId?: string | null
  onSelectBaby?: (id: string | null) => void
  initialBabies?: Baby[]
  initialTodayRecords?: FeedingRecord[]
  initialTodayHealthRecords?: HealthRecord[]
  initialSleepSourceRecords?: HealthMetricRecord[]
  initialRecentMemos?: DashboardMemo[]
  initialQuickRecordKeys?: QuickRecordKey[]
}

const quickRecordToneClasses: Record<RecordTypeMeta['tone'], { button: string; icon: string; text: string }> = {
  pink: { button: 'border-pink-100/60 from-pink-50 to-pink-100/80 focus-visible:ring-pink-500', icon: 'text-pink-500', text: 'text-pink-700' },
  blue: { button: 'border-brand-100/60 from-brand-50 to-brand-100/80 focus-visible:ring-brand-500', icon: 'text-brand-500', text: 'text-brand-700' },
  amber: { button: 'border-amber-100/60 from-amber-50 to-amber-100/80 focus-visible:ring-amber-500', icon: 'text-amber-500', text: 'text-amber-700' },
  plum: { button: 'border-plum-100/60 from-plum-50 to-plum-100/80 focus-visible:ring-plum-500', icon: 'text-plum-500', text: 'text-plum-700' },
  orange: { button: 'border-orange-100/60 from-orange-50 to-orange-100/80 focus-visible:ring-orange-500', icon: 'text-orange-500', text: 'text-orange-700' },
  emerald: { button: 'border-green-100/60 from-green-50 to-green-100/80 focus-visible:ring-emerald-500', icon: 'text-emerald-500', text: 'text-green-700' },
  red: { button: 'border-red-100/60 from-red-50 to-red-100/80 focus-visible:ring-red-500', icon: 'text-red-500', text: 'text-red-700' },
  teal: { button: 'border-sage-100/60 from-sage-50 to-sage-100/80 focus-visible:ring-brand-500', icon: 'text-sage-500', text: 'text-sage-700' },
  indigo: { button: 'border-clay-100/60 from-clay-50 to-clay-100/80 focus-visible:ring-brand-500', icon: 'text-clay-500', text: 'text-clay-700' },
}

function buildDailyStats(
  feedingData: FeedingRecord[],
  healthData: HealthRecord[],
  sleepSourceRecords?: HealthMetricRecord[],
  precomputedSleepCycle?: {
    cycle: SleepCycleDay | null
    activeOngoingSleep: ActiveOngoingSleep | null
  } | null,
): DailyStats {
  const todayStr = getBeijingToday()
  const summary = sleepSourceRecords
    ? summarizeDayMetrics(feedingData, healthData, todayStr, { sleepSourceRecords })
    : summarizeDayMetrics(feedingData, healthData, todayStr)
  const base: DailyStats = {
    bottleCount: summary.bottleCount,
    measuredBottleCount: summary.measuredBottleCount,
    milkMl: summary.milkMl,
    breastFeedingCount: summary.breastFeedingCount,
    totalBreastDuration: summary.totalBreastDuration,
    breastBottleCount: summary.breastBottleCount,
    totalBreastMilkAmount: summary.totalBreastMilkAmount,
    formulaCount: summary.formulaCount,
    totalFormulaAmount: summary.totalFormulaAmount,
    solidFoodCount: summary.solidFoodCount,
    adGiven: summary.adGiven,
    vitaminDGiven: summary.vitaminDGiven,
    weight: summary.weight,
    height: summary.height,
    temperature: summary.temperature,
    peeCount: summary.peeCount,
    poopCount: summary.poopCount,
    // 与统计页同口径：昨夜整段夜睡 + 今天白天小睡（醒来日）
    sleepDurationMinutes: summary.sleepCycle?.totalMinutes ?? 0,
    sleepCount: summary.sleepCycle?.sleepCount ?? 0,
    nightSleepMinutes: summary.sleepCycle?.nightMinutes ?? 0,
    daytimeSleepMinutes: summary.sleepCycle?.daytimeMinutes ?? 0,
    ongoingSleep: summary.activeOngoingSleep,
    lastFeedingTime: summary.lastMilkFeedingTime,
  }
  if (precomputedSleepCycle !== undefined) {
    base.sleepDurationMinutes = precomputedSleepCycle?.cycle?.totalMinutes ?? 0
    base.sleepCount = precomputedSleepCycle?.cycle?.sleepCount ?? 0
    base.nightSleepMinutes = precomputedSleepCycle?.cycle?.nightMinutes ?? 0
    base.daytimeSleepMinutes = precomputedSleepCycle?.cycle?.daytimeMinutes ?? 0
    base.ongoingSleep = precomputedSleepCycle?.activeOngoingSleep ?? null
  }
  return base
}

function getDashboardSleepDisplayTime(record: HealthRecord, todayStr: string): string {
  if (record.type !== 'SLEEP' || !record.sleepStartTime) {
    return record.recordedAt
  }
  if (extractDateStr(record.sleepStartTime) === todayStr) {
    return record.sleepStartTime
  }
  return record.sleepEndTime ?? record.sleepStartTime
}

function getBeijingDateDiffDays(targetIso: string, todayStr: string): number {
  return (getBeijingDateStartMs(extractDateStr(targetIso)) - getBeijingDateStartMs(todayStr)) / DAY_MS
}

export default function Dashboard(props: Props) {
  const { onSelectBaby } = props
  const initial = props.selectedBabyId ?? props.initialBabies?.[0]?.id ?? null
  const [selection, select] = useState(initial)
  const [switched, setSwitched] = useState(false)
  const current = props.onSelectBaby ? props.selectedBabyId ?? null : selection
  const preloaded = !switched && current === initial
  const changeBaby = useCallback((babyId: string | null) => {
    if (babyId && window.location.pathname === '/') window.history.replaceState(null, '', `/?babyId=${encodeURIComponent(babyId)}`)
    setSwitched(true)
    if (onSelectBaby) onSelectBaby(babyId)
    else select(babyId)
  }, [onSelectBaby])
  return <BabyAccessBoundary key={current} babyId={current}>
    <BabyDashboard {...props} selectedBabyId={current} onSelectBaby={changeBaby}
      initialTodayRecords={preloaded ? props.initialTodayRecords : undefined}
      initialTodayHealthRecords={preloaded ? props.initialTodayHealthRecords : undefined}
      initialSleepSourceRecords={preloaded ? props.initialSleepSourceRecords : undefined}
      initialRecentMemos={preloaded ? props.initialRecentMemos : undefined} />
  </BabyAccessBoundary>
}

function BabyDashboard({
  selectedBabyId,
  onSelectBaby,
  initialBabies = [],
  initialTodayRecords,
  initialTodayHealthRecords,
  initialSleepSourceRecords,
  initialRecentMemos = [],
  initialQuickRecordKeys = [...DEFAULT_QUICK_RECORD_KEYS],
}: Props) {
  const { openComposer, openFinishSleep } = useRecordComposer()
  const [babies, setBabies] = useState<Baby[]>(initialBabies)
  const [recentMemos, setRecentMemos] = useState(initialRecentMemos)
  const [loadError, setLoadError] = useState(false)
  const [memoError, setMemoError] = useState(false)
  const [revision, setRevision] = useState(0)
  const [todayRecords, setTodayRecords] = useState<FeedingRecord[]>(initialTodayRecords ?? [])
  const [todayHealthRecords, setTodayHealthRecords] = useState<HealthRecord[]>(initialTodayHealthRecords ?? [])
  const hasServerTodaySnapshot = initialTodayRecords !== undefined && initialTodayHealthRecords !== undefined
  const [stats, setStats] = useState<DailyStats | null>(
    hasServerTodaySnapshot
      ? buildDailyStats(initialTodayRecords, initialTodayHealthRecords, initialSleepSourceRecords)
      : null,
  )
  const [loading, setLoading] = useState(initialBabies.length === 0)
  const [nowMs, setNowMs] = useState<number | null>(null)
  const [previousFeed, setPreviousFeed] = useState<{ date: string; time: string } | null>(null)
  const resolvedSelectedBabyId = selectedBabyId ?? null
  const hasInitialTodayData = hasServerTodaySnapshot
  const todayDateStr = getBeijingToday()
  const loadedDate = useRef(todayDateStr)
  const lastFetchedAt = useRef(Date.now())

  useEffect(() => {
    setNowMs(Date.now())
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const openQuickRecord = (key: QuickRecordKey) => {
    if (key === 'GROUP_FEEDING') {
      openComposer(null, { scope: 'feeding' })
      return
    }
    if (key === 'GROUP_HEALTH') {
      openComposer(null, { scope: 'health' })
      return
    }
    openComposer(key === 'GROUP_MEMO' ? 'MEMO' : key, resolvedSelectedBabyId ? { patch: { babyId: resolvedSelectedBabyId } } : undefined)
  }

  // If a record was just saved, invalidate cache and trigger a client refresh after hydration
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedTs = window.sessionStorage.getItem('record_saved_ts')
      if (savedTs && Date.now() - Number(savedTs) < 10000) {
        invalidateRequestCache()
        setRevision(value => value + 1)
      }
    }
  }, [])

  const handleSelectBaby = useCallback((id: string | null) => onSelectBaby?.(id), [onSelectBaby])

  const fetchBabies = useCallback(async () => {
    try {
      const response = await fetch('/api/babies')
      if (!response.ok) {
        console.error('获取婴儿列表失败')
        setBabies([])
        return
      }
      const data = await response.json()
      if (Array.isArray(data)) {
        setBabies(data)
        if (data.length > 0 && !resolvedSelectedBabyId) {
          handleSelectBaby(data[0].id)
        }
      } else {
        setBabies([])
      }
    } catch (error) {
      console.error('获取婴儿列表失败:', error)
      setBabies([])
    } finally {
      setLoading(false)
    }
  }, [resolvedSelectedBabyId, handleSelectBaby])

  useEffect(() => {
    if (initialBabies.length > 0) {
      setBabies(initialBabies)
      setLoading(false)
      if (!resolvedSelectedBabyId) {
        handleSelectBaby(initialBabies[0].id)
      }
      return
    }

    fetchBabies()
  }, [fetchBabies, handleSelectBaby, initialBabies, resolvedSelectedBabyId])

  useEffect(() => {
    const refresh = () => setRevision(value => value + 1)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchedAt.current >= 15_000) {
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
    if (!resolvedSelectedBabyId || (revision === 0 && hasInitialTodayData && loadedDate.current === todayDateStr)) return
    const controller = new AbortController()
    const { signal } = controller
    if (todayDateStr !== loadedDate.current) {
      loadedDate.current = todayDateStr
      setTodayRecords([])
      setTodayHealthRecords([])
      setRecentMemos([])
      setStats(null)
    }
    void fetch(`/api/stats/day?babyId=${encodeURIComponent(resolvedSelectedBabyId)}&date=${todayDateStr}&include=feeding,health,sleepCycle`, { signal, cache: 'no-store' })
      .then(async response => {
        if (signal.aborted || notifyAccessFailure(response, resolvedSelectedBabyId) || !response.ok) throw new Error()
        const day = await response.json() as {
          feeding?: FeedingRecord[]
          health?: HealthRecord[]
          sleepCycle?: { cycle: SleepCycleDay | null; activeOngoingSleep: ActiveOngoingSleep | null }
        }
        if (!Array.isArray(day.feeding) || !Array.isArray(day.health)) throw new Error()
        if (signal.aborted) return
        lastFetchedAt.current = Date.now()
        const feedingData = day.feeding.map(record => ({ ...record, recordType: 'feeding' as const }))
        const healthData = day.health.map(record => ({ ...record, recordType: 'health' as const }))
        setTodayRecords(feedingData)
        setTodayHealthRecords(healthData)
        setStats(buildDailyStats(feedingData, healthData, undefined, day.sleepCycle ?? null))
        setLoadError(false)
      }).catch(() => { if (!signal.aborted) setLoadError(true) })
    void fetch(`/api/memo?babyId=${encodeURIComponent(resolvedSelectedBabyId)}&date=${todayDateStr}&completed=false&rangeDays=3`, { signal, cache: 'no-store' })
      .then(async response => {
        if (signal.aborted || notifyAccessFailure(response, resolvedSelectedBabyId) || !response.ok) throw new Error()
        const memos = await response.json()
        if (!Array.isArray(memos)) throw new Error()
        if (signal.aborted) return
        setRecentMemos(memos)
        setMemoError(false)
      }).catch(() => { if (!signal.aborted) setMemoError(true) })
    return () => controller.abort()
  }, [resolvedSelectedBabyId, revision, hasInitialTodayData, todayDateStr])

  const needsPreviousFeed = stats !== null && !stats.lastFeedingTime
  useEffect(() => {
    if (!needsPreviousFeed || !resolvedSelectedBabyId) return
    const controller = new AbortController()
    const { signal } = controller
    const date = shiftBeijingDate(todayDateStr, -1)
    void fetch(`/api/feeding?babyId=${encodeURIComponent(resolvedSelectedBabyId)}&date=${date}`, { signal, cache: 'no-store' })
      .then(async response => {
        if (signal.aborted || notifyAccessFailure(response, resolvedSelectedBabyId) || !response.ok) throw new Error()
        const records = await response.json()
        if (signal.aborted || !Array.isArray(records)) return
        const time = summarizeDayMetrics(records, [], date).lastMilkFeedingTime
        setPreviousFeed(time ? { date, time } : null)
      }).catch(() => { if (!signal.aborted) setPreviousFeed(null) })
    return () => controller.abort()
  }, [needsPreviousFeed, resolvedSelectedBabyId, todayDateStr, revision])

  const sortedTodayRecords = useMemo(() => {
    const todayStr = getBeijingToday()
    return [...todayRecords, ...todayHealthRecords]
      .sort((a, b) => {
        const getTime = (rec: typeof a) => {
          if (rec.recordType === 'feeding') return new Date(rec.startTime).getTime()
          const hr = rec as HealthRecord
          return new Date(getDashboardSleepDisplayTime(hr, todayStr)).getTime()
        }
        return getTime(b) - getTime(a)
      })
  }, [todayRecords, todayHealthRecords])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-brand-100 border-t-brand-500"></div>
      </div>
    )
  }

  if (babies.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="text-center py-16">
          <BabyIcon size={64} className="mx-auto text-foreground-subtle mb-4" />
          <h2 className="text-2xl font-bold text-foreground mb-2">还没有添加宝宝</h2>
          <p className="text-foreground-soft mb-6">请先添加宝宝信息开始记录</p>
          <Link
            href="/settings"
            className="inline-flex items-center px-6 py-3 gradient-primary text-white rounded-button shadow-elevated hover:opacity-90 transition"
          >
            <PlusCircle size={20} className="mr-2" />
            添加宝宝
          </Link>
        </div>
      </div>
    )
  }

  const selectedBaby = babies.find(b => b.id === resolvedSelectedBabyId)
  const writable = selectedBaby?.role === 'EDITOR' || selectedBaby?.role === 'OWNER'

  const ongoingSleepMinutes = stats?.ongoingSleep && nowMs
    ? Math.max(1, Math.floor((nowMs - new Date(stats.ongoingSleep.startTime).getTime()) / 60_000))
    : null

  const lastFeed = stats?.lastFeedingTime ?? (previousFeed?.date === shiftBeijingDate(todayDateStr, -1) ? previousFeed.time : null)
  const lastFeedElapsedMinutes = lastFeed && nowMs
    ? Math.max(0, Math.floor((nowMs - new Date(lastFeed).getTime()) / 60_000))
    : null

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-3.5 space-y-3.5">

      {selectedBaby && (
        <div className="dashboard-hero rounded-card p-4 shadow-card border border-orange-100/90">
          <div className="flex items-center gap-3">
            <div className="baby-avatar w-12 h-12 sm:w-13 sm:h-13 rounded-2xl flex items-center justify-center flex-shrink-0 shadow-sm border border-white/80">
              <BabyIcon size={24} className="text-brand-600 sm:hidden" />
              <BabyIcon size={26} className="text-brand-600 hidden sm:block" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-foreground truncate">{selectedBaby.name}</h2>
                <span className="shrink-0 text-[11px] font-medium text-amber-800/70 bg-amber-50/90 border border-amber-200/60 px-2 py-0.5 rounded-full">
                  {todayDateStr.slice(5).replace('-', '月')}日
                </span>
              </div>
              <p className="text-xs sm:text-sm text-stone-500 whitespace-nowrap overflow-hidden text-ellipsis mt-0.5">
                {calculateBeijingAge(selectedBaby.birthDate, todayDateStr)} · {extractDateStr(selectedBaby.birthDate).replace(/-/g, '.')}出生
              </p>
            </div>
          </div>

          {babies.length > 1 && (
            <div className="mt-3 pt-2.5 border-t border-orange-100/80 flex items-center gap-1.5 overflow-x-auto mobile-scroll-row">
              <span className="text-[11px] text-stone-400 shrink-0 mr-0.5">切换宝宝:</span>
              {babies.map((baby) => {
                const isSelected = baby.id === resolvedSelectedBabyId
                return (
                  <button
                    key={baby.id}
                    type="button"
                    onClick={() => handleSelectBaby(baby.id)}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-medium transition ${
                      isSelected
                        ? 'bg-brand-500 text-white shadow-sm'
                        : 'bg-white/90 text-stone-600 border border-orange-100 hover:bg-orange-50'
                    }`}
                  >
                    {baby.name}
                  </button>
                )
              })}
            </div>
          )}

          {stats && (stats.ongoingSleep || lastFeed) && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {stats.ongoingSleep && resolvedSelectedBabyId && (
                <span className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-0.5 rounded-full bg-plum-50 border border-plum-200/70 text-plum-700 text-xs font-medium">
                  <span className="h-2 w-2 rounded-full bg-plum-500 animate-pulse shrink-0" />
                  <span>
                    正在睡觉 · {formatBeijingTime(stats.ongoingSleep.startTime)}入睡
                    {ongoingSleepMinutes !== null && `（已睡${formatDurationChinese(ongoingSleepMinutes, true)}）`}
                  </span>
                  {writable && <button
                    type="button"
                    onClick={() => openFinishSleep({
                      recordId: stats.ongoingSleep!.id,
                      babyId: resolvedSelectedBabyId,
                      startTime: stats.ongoingSleep!.startTime,
                    })}
                    className="ml-0.5 rounded-full bg-plum-600 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-plum-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-plum-500"
                  >
                    醒了
                  </button>}
                </span>
              )}
              {lastFeed && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50/90 border border-rose-200/70 text-rose-700 text-xs font-medium">
                  <Clock size={12} className="text-rose-500 shrink-0" />
                  上次喂奶 {stats.lastFeedingTime ? '' : '昨天 '}{formatBeijingTime(lastFeed)}
                  {lastFeedElapsedMinutes !== null && (
                    lastFeedElapsedMinutes < 1
                      ? ' · 刚刚'
                      : ` · 已过${formatDurationChinese(lastFeedElapsedMinutes, true)}`
                  )}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {(loadError || memoError) && <button type="button" onClick={() => setRevision(value => value + 1)}
        className="min-h-11 w-full rounded-xl bg-surface px-3 text-left text-sm text-amber-800">
        {[loadError && '今日记录', memoError && '近期备忘'].filter(Boolean).join('和')}更新失败，显示的内容可能已过期 · 重试
      </button>}
      {stats && <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white rounded-card p-3 shadow-card border border-orange-100/80">
          <div className="flex items-center justify-between mb-1">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-pink-600">
              <Droplets size={15} className="text-pink-500" />
              亲喂
            </span>
            <span className="text-[11px] text-stone-400">今日</span>
          </div>
          <p className="text-2xl font-extrabold text-foreground tracking-tight tabular-nums leading-tight">
            {stats.breastFeedingCount ? `${stats.breastFeedingCount} 次` : '—'}
          </p>
          <p className="text-[11px] text-stone-500 mt-1 truncate">
            {stats.totalBreastDuration ? `${stats.totalBreastDuration} 分钟 · 不折算奶量` : stats.breastFeedingCount ? '未记录时长' : '暂无亲喂记录'}
          </p>
        </div>

        <div className="bg-white rounded-card p-3 shadow-card border border-orange-100/80">
          <div className="flex items-center justify-between mb-1">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-sage-600">
              <Milk size={15} className="text-sage-500" />
              瓶喂
            </span>
            <span className="text-[11px] text-stone-400">{stats.bottleCount > stats.measuredBottleCount ? '部分未记量' : '今日'}</span>
          </div>
          <p className="text-2xl font-extrabold text-foreground tracking-tight tabular-nums leading-tight">
            {stats.milkMl == null ? '—' : `${stats.milkMl} ml`}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">
            {stats.breastBottleCount || stats.formulaCount
              ? [stats.breastBottleCount && `母乳 ${stats.breastBottleCount} 次（${stats.totalBreastMilkAmount ? `${stats.totalBreastMilkAmount} ml` : '未记量'}）`,
                stats.formulaCount && `配方奶 ${stats.formulaCount} 次（${stats.totalFormulaAmount ? `${stats.totalFormulaAmount} ml` : '未记量'}）`].filter(Boolean).join(' · ')
              : '未记录瓶喂量'}
          </p>
        </div>

        <div className="bg-white rounded-card p-3 shadow-card border border-orange-100/80">
          <div className="flex items-center justify-between mb-1">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-plum-600">
              <Moon size={15} className="text-plum-500" />
              睡眠记录
            </span>
            <span className="text-[11px] text-stone-400">{stats?.ongoingSleep ? '睡中' : '昨夜+今日'}</span>
          </div>
          <p className="text-xl sm:text-2xl font-extrabold text-foreground tracking-tight tabular-nums leading-tight">
            {stats.sleepDurationMinutes ? formatDurationChinese(stats.sleepDurationMinutes, true) : '—'}
          </p>
          <p className="text-[11px] text-stone-500 mt-1 leading-tight">
            {stats.ongoingSleep ? '睡眠进行中' : !stats.sleepCount ? '暂无睡眠记录' : !stats.nightSleepMinutes ? '仅记录小睡' : !stats.daytimeSleepMinutes ? '仅记录夜间睡眠' : `共 ${stats.sleepCount} 段`}
          </p>
          <p className="text-[10px] text-stone-400 mt-0.5 leading-tight tabular-nums">
            昨夜 {stats?.nightSleepMinutes ? formatDurationChinese(stats.nightSleepMinutes, true) : '—'}
            <span className="text-stone-300"> · </span>
            小睡 {stats?.daytimeSleepMinutes ? formatDurationChinese(stats.daytimeSleepMinutes, true) : '—'}
          </p>
        </div>

        <div className="bg-white rounded-card p-3 shadow-card border border-orange-100/80">
          <div className="flex items-center justify-between mb-1">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600">
              <BabyIcon size={15} className="text-amber-500" />
              尿布
            </span>
            <span className="text-[11px] text-stone-400">今日</span>
          </div>
          <div className="flex items-baseline gap-2.5 mt-0.5">
            <div>
              <span className="text-xl font-extrabold text-foreground tabular-nums">{stats?.peeCount || 0}</span>
              <span className="text-[11px] text-stone-500 ml-0.5">小便</span>
            </div>
            <span className="text-[var(--border-strong)]">·</span>
            <div>
              <span className="text-xl font-extrabold text-foreground tabular-nums">{stats?.poopCount || 0}</span>
              <span className="text-[11px] text-stone-500 ml-0.5">大便</span>
            </div>
          </div>
          <p className="text-[11px] text-stone-500 mt-1">{stats.peeCount || stats.poopCount ? '已记录次数' : '暂无尿布记录'}</p>
        </div>
      </div>

      <div className="bg-white rounded-card px-3.5 py-2.5 shadow-card border border-orange-100/80 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-500 mr-0.5">
          <Pill size={14} className="text-orange-500" />
          营养与体征
        </span>
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${
            stats?.adGiven
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
              : 'bg-stone-50 text-stone-500 border-stone-200/80'
          }`}
        >
          维生素 AD {stats.adGiven ? '已记录' : '未记录'}
        </span>
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${
            stats?.vitaminDGiven
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
              : 'bg-stone-50 text-stone-500 border-stone-200/80'
          }`}
        >
          维生素 D {stats.vitaminDGiven ? '已记录' : '未记录'}
        </span>
        {(stats?.solidFoodCount || 0) > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200/80">
            <Utensils size={12} className="text-amber-600" />
            辅食 {stats?.solidFoodCount}次
          </span>
        )}
        {stats?.temperature && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-surface-muted text-foreground-soft border border-border-soft">
            <Thermometer size={12} />
            体温 {stats.temperature}°C
          </span>
        )}
        {stats?.weight && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70">
            <Scale size={12} className="text-emerald-600" />
            体重 {stats.weight}kg
          </span>
        )}
        {stats?.height && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-sage-50 text-sage-700 border border-sage-200/70">
            <Ruler size={12} className="text-sage-600" />
            身高 {stats.height}cm
          </span>
        )}
      </div>

      </>}

      {writable && <div className="bg-white rounded-card p-3.5 shadow-card border border-orange-100/80">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-sm font-bold text-foreground">快捷记录</h3>
          <Link
            href="/settings/quick-records"
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-400 hover:text-brand-600 transition"
          >
            <SlidersHorizontal size={12} />
            自定义
          </Link>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {initialQuickRecordKeys.map(key => {
            const item = getQuickRecordMeta(key)
            const tone = quickRecordToneClasses[item.tone]
            const Icon = item.icon
            return (
              <button
                key={key}
                type="button"
                onClick={() => openQuickRecord(key)}
                aria-label={`添加${item.label}记录`}
                className={`flex w-full flex-col items-center rounded-button border bg-gradient-to-b py-2.5 transition hover:shadow-pressed active:scale-95 focus-visible:outline-none focus-visible:ring-2 ${tone.button}`}
              >
                <span className="mb-1"><Icon size={20} className={tone.icon} /></span>
                <span className={`max-w-full truncate px-1 text-[11px] font-semibold ${tone.text}`}>{item.label}</span>
              </button>
            )
          })}
        </div>
      </div>}

      {resolvedSelectedBabyId && selectedBaby?.growthEnabled !== false && <GrowthSummary babyId={resolvedSelectedBabyId} />}

      {/* 近3天备忘提醒 - 紧凑控件 */}
      {recentMemos.length > 0 && (
        <div className="bg-white rounded-card p-3 shadow-card border border-orange-100/80">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5">
              <ClipboardList size={14} className="text-brand-500" />
              <h3 className="text-xs font-semibold text-stone-600">近期备忘</h3>
            </div>
            <Link href={statsHref('memos', resolvedSelectedBabyId)} className="text-[11px] font-medium text-brand-600 hover:text-brand-500 transition">
              查看全部
            </Link>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {recentMemos.map(memo => {
              const diffDays = getBeijingDateDiffDays(memo.scheduledAt, todayDateStr)
              const isOverdue = diffDays < 0
              const isToday = diffDays === 0

              let badgeText: string
              let containerClass: string
              if (isOverdue) {
                badgeText = `逾期${Math.abs(diffDays)}天`
                containerClass = 'bg-red-50 border-red-100'
              } else if (isToday) {
                badgeText = '今天到期'
                containerClass = 'bg-amber-50 border-amber-200/70'
              } else {
                badgeText = `${diffDays}天后`
                containerClass = 'bg-orange-50/70 border-orange-100'
              }

              return (
                <div key={memo.id} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${containerClass}`}>
                  <span className="text-xs text-foreground truncate max-w-[9rem]">{memo.title}</span>
                  <span className={`shrink-0 text-[10px] font-bold ${isOverdue ? 'text-red-600' : isToday ? 'text-amber-700' : 'text-brand-600'}`}>
                    {badgeText}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="bg-white rounded-card p-3.5 shadow-card border border-orange-100/80">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-foreground">今日记录</h3>
            <span className="text-[11px] font-medium text-stone-400 bg-orange-50/80 px-2 py-0.5 rounded-full">
              {stats ? `共 ${sortedTodayRecords.length} 条` : '—'}
            </span>
          </div>
          <Link href={resolvedSelectedBabyId ? `/timeline?babyId=${encodeURIComponent(resolvedSelectedBabyId)}` : '/timeline'} className="text-xs font-semibold text-brand-600 hover:text-brand-500 flex items-center">
            时间轴 <ChevronRight size={15} />
          </Link>
        </div>

        {todayRecords.length === 0 && todayHealthRecords.length === 0 ? (
          <div className="text-center py-7 text-stone-500">
            <p className="text-sm font-medium text-stone-600">{loadError ? '今日记录暂时无法读取' : stats ? '今天还没有记录' : '正在读取今日记录…'}</p>
            {writable && stats && <p className="text-xs text-stone-400 mt-1">可以用上方快捷按钮添加第一条记录</p>}
          </div>
        ) : (
          <div className="divide-y divide-orange-100/60">
            {sortedTodayRecords
              .map((record) => {
                const time = record.recordType === 'feeding'
                  ? (record as FeedingRecord).startTime
                  : getDashboardSleepDisplayTime(record as HealthRecord, todayDateStr)

                return (
                  <div
                    key={record.id}
                    className="flex items-center gap-2.5 py-2.5 first:pt-1 last:pb-1"
                  >
                    <span className="w-11 shrink-0 font-mono text-xs font-semibold text-clay-700 tabular-nums">
                      {formatBeijingTime(time)}
                    </span>
                    <div className="w-7 h-7 rounded-full bg-orange-50/90 border border-orange-100/80 flex items-center justify-center flex-shrink-0">
                      {getRecordIcon(record.type)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium leading-5 text-foreground">
                        {getRecordTitle(record as DisplayRecord)}
                      </p>
                      {record.notes && (
                        <p className="text-xs text-stone-400 truncate mt-0.5">{record.notes}</p>
                      )}
                    </div>
                  </div>
                )
              })}
          </div>
        )}
      </div>
    </div>
  )
}
