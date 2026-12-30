'use client'

import { useState, useEffect, useCallback, useMemo, useRef, memo, useLayoutEffect } from 'react'
import TimelineEditRecordModal from '@/components/TimelineEditRecordModal'
import ConfirmDialog from '@/components/ConfirmDialog'
import RecordActionMenu from '@/components/RecordActionMenu'
import { statsHref } from '@/lib/stats-navigation'
import { formatBeijingTime, getBeijingHour, formatDurationChinese, toBeijingISO } from '@/lib/time'
import { getBeijingDateStr, getBeijingDayRange, getBeijingDaysAgoStr, DAY_MS } from '@/lib/beijing-date'
import { isCalendarDate } from '@/lib/timeline-location'
import { notifyAccessFailure } from './record-composer/composer-context'
import { summarizeSleepCoverage, type SleepCycleDay } from '@/lib/sleep-trend'
import { summarizeDayMetrics, type HealthMetricRecord } from '@/lib/daily-metrics'
import { dedupeRequest, invalidateRequestCache } from '@/lib/client-request-cache'
import type { PreloadedTimelineRecord } from '@/lib/server-timeline'
import type { PrimaryToothCode } from '@/lib/tooth-eruptions'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, Trash2 } from 'lucide-react'
import { getRecordIcon, getRecordTitle } from '@/lib/record-display'
import type { DisplayRecord } from '@/lib/record-display'
import type { ObservationReport } from '@/lib/milestones'

interface Baby {
  id: string
  name: string
  role?: 'OWNER' | 'EDITOR' | 'VIEWER'
}

interface FeedingRecord {
  id: string
  updatedAt?: string
  type: string
  startTime: string
  endTime?: string | null
  leftBreastDuration?: number | null
  rightBreastDuration?: number | null
  breastMilkAmount?: number | null
  formulaAmount?: number | null
  solidFoodName?: string | null
  solidFoodAmount?: string | null
  adGiven?: boolean | null
  notes?: string | null
  babyId: string
  baby?: Baby
  recordType: 'feeding'
}

interface HealthRecord {
  id: string
  updatedAt?: string
  type: string
  recordedAt: string
  visitKey?: string | null
  headCircumference?: number | null
  weight?: number | null
  height?: number | null
  temperature?: number | null
  medicationName?: string | null
  medicationDose?: string | null
  vaccineName?: string | null
  vaccineProduct?: string | null
  vaccineKind?: string | null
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
  babyId: string
  baby?: Baby
  recordType: 'health'
}

type TimelineRecord = FeedingRecord | HealthRecord
type TimelineCategory = 'all' | 'feeding' | 'sleep' | 'diaper' | 'health'

function getRecordCategory(record: TimelineRecord): Exclude<TimelineCategory, 'all'> {
  if (record.recordType === 'feeding') return 'feeding'
  if (record.type === 'SLEEP') return 'sleep'
  if (record.type === 'DIAPER') return 'diaper'
  return 'health'
}

function isMilkFeedingRecord(record: TimelineRecord): record is FeedingRecord {
  return (
    record.recordType === 'feeding' &&
    (record.type === 'BREAST_MILK' || record.type === 'BREAST_MILK_BOTTLE' || record.type === 'FORMULA')
  )
}

interface Props {
  selectedBabyId: string | null
  growthEnabled?: boolean
  onSelectBaby: (id: string | null) => void
  initialBabies?: Baby[]
  initialSelectedBabyId?: string | null
  initialDate?: string
  preserveInitialDate?: boolean
  initialRecords?: PreloadedTimelineRecord[]
  initialSleepSourceRecords?: HealthMetricRecord[]
  initialValidDates?: string[]
}

function buildTimelineCacheKey(babyId: string, dateStr: string) {
  return `timeline:${babyId}:${dateStr}`
}

function buildTimelineDatesCacheKey(babyId: string) {
  return `timeline-dates:${babyId}`
}

function dateStringToBeijingDate(dateStr: string) {
  return new Date(toBeijingISO(`${dateStr}T12:00`))
}

/**
 * Returns the time to use when displaying or sorting a SLEEP health record,
 * taking into account whether the record is being viewed from the sleep-start
 * date or the wake-up date (cross-midnight scenario).
 *
 * - If sleepStartTime falls within `viewingDateStr` → use sleepStartTime
 *   (the record started on this day, show when it began)
 * - Otherwise (cross-midnight: viewed from the wake-up date) → use
 *   sleepEndTime ?? recordedAt (show the wake-up time)
 */
function getSleepRecordDisplayTime(record: HealthRecord, viewingDateStr: string): string {
  if (record.type !== 'SLEEP' || !record.sleepStartTime) {
    return record.recordedAt
  }
  if (getBeijingDateStr(record.sleepStartTime) === viewingDateStr) {
    return record.sleepStartTime
  }
  return record.sleepEndTime ?? record.sleepStartTime
}

function belongsToDay(record: TimelineRecord, babyId: string, dateStr: string) {
  if (record?.babyId !== babyId) return false
  if (record.recordType === 'feeding') return getBeijingDateStr(record.startTime) === dateStr
  if (getBeijingDateStr(record.recordedAt) === dateStr) return true
  if (record.type !== 'SLEEP' || !record.sleepStartTime) return false
  const { start, end } = getBeijingDayRange(dateStr)
  const sleepStart = Date.parse(record.sleepStartTime)
  if (sleepStart > end.getTime()) return false
  return record.sleepEndTime ? Date.parse(record.sleepEndTime) > start.getTime() : sleepStart >= start.getTime() - DAY_MS
}

async function readTimeline(url: string, babyId: string, signal?: AbortSignal) {
  const response = await fetch(url, { cache: 'no-store', signal })
  if (signal?.aborted || notifyAccessFailure(response, babyId) || !response.ok) throw new Error('时间轴读取失败')
  return response.json()
}

async function fetchTimelineRecords(babyId: string, dateStr: string) {
  const query = new URLSearchParams({ babyId, date: dateStr })
  const [feedingData, healthData] = await Promise.all([
    readTimeline(`/api/feeding?${query}`, babyId),
    readTimeline(`/api/health?${query}`, babyId),
  ])
  if (!Array.isArray(feedingData) || !Array.isArray(healthData)) throw new Error('记录格式错误')
  const records = [
    ...feedingData.map((r: FeedingRecord) => ({ ...r, recordType: 'feeding' as const })),
    ...healthData.map((r: HealthRecord) => ({ ...r, recordType: 'health' as const })),
  ]
  if (!records.every(record => belongsToDay(record, babyId, dateStr))) throw new Error('记录与当前宝宝或日期不符')
  return records.sort((a, b) => {
    const getTime = (rec: FeedingRecord | HealthRecord) => {
      if (rec.recordType === 'feeding') return new Date(rec.startTime).getTime()
      const hr = rec as HealthRecord
      return new Date(getSleepRecordDisplayTime(hr, dateStr)).getTime()
    }
    return getTime(b) - getTime(a)
  })
}

async function fetchTimelineValidDates(babyId: string) {
  const data = await readTimeline(`/api/timeline-dates?babyId=${encodeURIComponent(babyId)}`, babyId)
  if (!Array.isArray(data) || !data.every(isCalendarDate)) throw new Error('日期格式错误')
  return data as string[]
}

function findAdjacentValidDate(validDates: string[], currentDateStr: string, direction: 'prev' | 'next') {
  const currentTs = dateStringToBeijingDate(currentDateStr).getTime()

  if (direction === 'prev') {
    const olderDates = validDates.filter((dateStr) => dateStringToBeijingDate(dateStr).getTime() < currentTs)
    return olderDates[0] ?? null
  }

  const newerDates = [...validDates]
    .filter((dateStr) => dateStringToBeijingDate(dateStr).getTime() > currentTs)
    .sort((a, b) => a.localeCompare(b))
  return newerDates[0] ?? null
}

const TimelineRecordItem = memo(function TimelineRecordItem({
  growthEnabled,
  record,
  viewingDateStr,
  intervalLabel,
  canEdit,
  onEdit,
  onDelete,
  menuOpenId,
  onMenuToggle,
}: {
  record: TimelineRecord
  growthEnabled: boolean
  viewingDateStr: string
  intervalLabel?: string | null
  canEdit: boolean
  onEdit: (record: TimelineRecord) => void
  onDelete: (id: string, type: 'feeding' | 'health') => void
  menuOpenId: string | null
  onMenuToggle: (id: string | null) => void
}) {
  const isFeeding = record.recordType === 'feeding'
  const time = isFeeding
    ? record.startTime
    : getSleepRecordDisplayTime(record as HealthRecord, viewingDateStr)
  const isMenuOpen = menuOpenId === record.id
  const visitKey = record.recordType === 'health' ? record.visitKey : null
  const title = getRecordTitle(record as DisplayRecord)

  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2.5 bg-surface hover:bg-orange-50/40 rounded-element border border-orange-100/70 transition">
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span className="w-11 shrink-0 font-mono text-xs font-semibold text-clay-700 tabular-nums">
          {formatBeijingTime(time)}
        </span>
        <div className="w-8 h-8 rounded-full bg-orange-50/90 border border-orange-100/80 flex items-center justify-center flex-shrink-0">
          {getRecordIcon(record.type)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <p className="break-words text-sm font-medium leading-5 text-foreground">
              {title}
            </p>
            {intervalLabel && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-600 border border-rose-100 text-[10px] font-medium whitespace-nowrap">
                间隔 {intervalLabel}
              </span>
            )}
          </div>
          {record.notes && (
            <p className="text-xs text-stone-400 truncate mt-0.5">{record.notes}</p>
          )}
          {visitKey && (
            <p className="mt-1 text-xs text-foreground-muted">
              儿保测量 · 日期随到访调整
              {canEdit && growthEnabled && <Link className="ml-2 font-semibold text-brand-600"
                href={`/stats?tab=growth&babyId=${encodeURIComponent(record.babyId)}#checkup-${encodeURIComponent(visitKey)}`}>
                去儿保更正
              </Link>}
            </p>
          )}
        </div>
      </div>
      {canEdit && visitKey ? (
        <button type="button" className="mobile-touch-target shrink-0 text-foreground-muted"
          onClick={() => onDelete(record.id, 'health')} aria-label={`删除${title}`}>
          <Trash2 size={17} />
        </button>
      ) : canEdit && <div className="shrink-0">
        <RecordActionMenu
          open={isMenuOpen}
          onOpenChange={(open) => onMenuToggle(open ? record.id : null)}
          onEdit={() => onEdit(record)}
          onDelete={() => onDelete(record.id, isFeeding ? 'feeding' : 'health')}
          ariaLabel={`${title}操作`}
        />
      </div>}
    </div>
  )
})

const TimelineRecordSection = memo(function TimelineRecordSection({
  growthEnabled,
  label,
  timeRange,
  records,
  viewingDateStr,
  feedingIntervalById,
  canEdit,
  onEdit,
  onDelete,
  menuOpenId,
  onMenuToggle,
}: {
  label: string
  timeRange: string
  growthEnabled: boolean
  records: TimelineRecord[]
  viewingDateStr: string
  feedingIntervalById: Map<string, string>
  canEdit: boolean
  onEdit: (record: TimelineRecord) => void
  onDelete: (id: string, type: 'feeding' | 'health') => void
  menuOpenId: string | null
  onMenuToggle: (id: string | null) => void
}) {
  if (records.length === 0) return null

  return (
    <div>
      <div className="flex items-center gap-2 px-3 pt-3 pb-1.5">
        <span className="text-xs font-bold text-foreground-soft">{label}</span>
        <span className="text-[10px] text-stone-400 font-mono">{timeRange}</span>
        <div className="flex-1 h-px bg-orange-100/80"></div>
        <span className="text-[11px] font-medium text-stone-400">{records.length}条</span>
      </div>
      <div className="space-y-1.5 px-3 pb-3">
        {records.map((record) => (
          <TimelineRecordItem
            growthEnabled={growthEnabled}
            key={record.id}
            record={record}
            viewingDateStr={viewingDateStr}
            intervalLabel={feedingIntervalById.get(record.id) ?? null}
            canEdit={canEdit}
            onEdit={onEdit}
            onDelete={onDelete}
            menuOpenId={menuOpenId}
            onMenuToggle={onMenuToggle}
          />
        ))}
      </div>
    </div>
  )
})

export default function TimelineComponent({
  growthEnabled = true,
  selectedBabyId,
  onSelectBaby,
  initialBabies = [],
  initialSelectedBabyId = null,
  initialDate,
  preserveInitialDate = false,
  initialRecords = [],
  initialSleepSourceRecords,
  initialValidDates = [],
}: Props) {
  const [babies, setBabies] = useState<Baby[]>(initialBabies)
  const [loading, setLoading] = useState(initialBabies.length === 0)
  const [babyError, setBabyError] = useState(false)
  const [datesError, setDatesError] = useState(false)
  const [observationError, setObservationError] = useState(false)
  const [writeDenied, setWriteDenied] = useState(selectedBabyId !== initialSelectedBabyId)
  const [revision, setRevision] = useState(0)
  const [currentDate, setCurrentDate] = useState(() => (
    initialDate ? dateStringToBeijingDate(initialDate) : new Date()
  ))
  const [isCalendarOpen, setIsCalendarOpen] = useState(false)
  const [calendarHint, setCalendarHint] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; type: 'feeding' | 'health' } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [actionError, setActionError] = useState('')
  const [editingRecord, setEditingRecord] = useState<TimelineRecord | null>(null)
  const [editError, setEditError] = useState('')
  const editingRecordRef = useRef<TimelineRecord | null>(null)
  editingRecordRef.current = editingRecord
  const [sleepCycleOverride, setSleepCycleOverride] = useState<{ key: string; cycle: SleepCycleDay | null } | null>(null)
  const [recordMenuOpenId, setRecordMenuOpenId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [activeCategory, setActiveCategory] = useState<TimelineCategory>('all')
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const datePickerWrapperRef = useRef<HTMLDivElement | null>(null)
  const currentDateStr = getBeijingDateStr(currentDate)
  const canEdit = !writeDenied && babies.some(baby => baby.id === selectedBabyId && (baby.role === 'OWNER' || baby.role === 'EDITOR'))
  const hasInitialData = !!initialDate && selectedBabyId === initialSelectedBabyId
  const [validDates, setValidDates] = useState<string[]>(hasInitialData ? initialValidDates : [])
  const [datesReady, setDatesReady] = useState(hasInitialData)
  const [day, setDay] = useState<{ key: string; records: TimelineRecord[] | null } | null>(() => {
    if (!hasInitialData || !selectedBabyId || !initialDate) return null
    if (!initialRecords.every(record => belongsToDay(record, selectedBabyId, initialDate))) return null
    return { key: buildTimelineCacheKey(selectedBabyId, initialDate), records: initialRecords }
  })
  const dayKey = selectedBabyId ? buildTimelineCacheKey(selectedBabyId, currentDateStr) : ''
  const isFetchingRecords = day?.key !== dayKey
  const recordsError = !isFetchingRecords && day?.records === null
  const records = useMemo(() => day?.key === dayKey ? day.records ?? [] : [], [day, dayKey])
  const [observations, setObservations] = useState<ObservationReport>()
  const refresh = useCallback(() => {
    if (selectedBabyId) {
      invalidateRequestCache(`timeline:${selectedBabyId}:`)
      invalidateRequestCache(buildTimelineDatesCacheKey(selectedBabyId))
    }
    setDay(null)
    setDatesReady(false)
    setDatesError(false)
    setObservationError(false)
    setObservations(undefined)
    setRevision(value => value + 1)
  }, [selectedBabyId])

  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === 'visible' && !editingRecordRef.current) refresh()
    }
    window.addEventListener('baby-feed:records-updated', refresh)
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.removeEventListener('baby-feed:records-updated', refresh)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [refresh])

  useEffect(() => {
    if (!selectedBabyId) return
    if (revision === 0 && initialSleepSourceRecords && selectedBabyId === initialSelectedBabyId && currentDateStr === initialDate) {
      return
    }
    const controller = new AbortController()
    fetch(`/api/stats/day?babyId=${encodeURIComponent(selectedBabyId)}&date=${encodeURIComponent(currentDateStr)}&include=sleepCycle`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async response => {
        if (controller.signal.aborted || !response.ok) return null
        return response.json() as Promise<{ sleepCycle?: { cycle: SleepCycleDay | null } }>
      })
      .then(data => {
        if (!controller.signal.aborted && data?.sleepCycle) {
          setSleepCycleOverride({ key: dayKey, cycle: data.sleepCycle.cycle })
        }
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [selectedBabyId, currentDateStr, dayKey, revision, initialSleepSourceRecords, initialSelectedBabyId, initialDate])
  useEffect(() => {
    if (!selectedBabyId) return
    const controller = new AbortController()
    readTimeline(`/api/milestones?babyId=${encodeURIComponent(selectedBabyId)}`, selectedBabyId, controller.signal)
      .then((data: ObservationReport) => {
        if (data.babyId !== selectedBabyId || !Array.isArray(data.records)) throw new Error('观察记录格式错误')
        if (!controller.signal.aborted) setObservations(data)
      })
      .catch(() => { if (!controller.signal.aborted) setObservationError(true) })
    return () => controller.abort()
  }, [selectedBabyId, revision])
  const dayObservations = observations && observations.babyId === selectedBabyId
    ? observations.records.filter(record => record.date === currentDateStr && record.age) : []

  // If a record was just saved, invalidate cache and trigger a client refresh after hydration
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedTs = window.sessionStorage.getItem('record_saved_ts')
      if (savedTs && Date.now() - Number(savedTs) < 10000) {
        invalidateRequestCache()
        refresh()
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (revision === 0 && initialBabies.length > 0 && selectedBabyId && selectedBabyId === initialSelectedBabyId) return
    const controller = new AbortController()
    setBabyError(false)
    readTimeline('/api/babies', selectedBabyId ?? '', controller.signal)
      .then((data: Baby[]) => {
        if (controller.signal.aborted) return
        if (!Array.isArray(data)) throw new Error('宝宝列表格式错误')
        if (selectedBabyId && !data.some(baby => baby.id === selectedBabyId)) {
          notifyAccessFailure(new Response(null, { status: 404 }), selectedBabyId)
          return
        }
        setBabies(data)
        setWriteDenied(false)
        if (data.length && !selectedBabyId) onSelectBaby(data[0].id)
      })
      .catch(() => { if (!controller.signal.aborted) setBabyError(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [initialBabies, initialSelectedBabyId, onSelectBaby, selectedBabyId, revision])

  const prefetchDate = useCallback((babyId: string, dateStr: string) => {
    void dedupeRequest(buildTimelineCacheKey(babyId, dateStr), () => fetchTimelineRecords(babyId, dateStr)).catch(() => undefined)
  }, [])

  const prefetchAdjacentDates = useCallback((babyId: string, centerDateStr: string) => {
    const previousDateStr = findAdjacentValidDate(validDates, centerDateStr, 'prev')
    const nextDateStr = findAdjacentValidDate(validDates, centerDateStr, 'next')

    if (previousDateStr) {
      prefetchDate(babyId, previousDateStr)
    }

    if (nextDateStr) {
      prefetchDate(babyId, nextDateStr)
    }
  }, [prefetchDate, validDates])

  useEffect(() => {
    if (!selectedBabyId || datesReady) return
    let cancelled = false
    void dedupeRequest(buildTimelineDatesCacheKey(selectedBabyId), () => fetchTimelineValidDates(selectedBabyId))
      .then(data => {
        if (cancelled) return
        setValidDates(data)
        setDatesReady(true)
      })
      .catch(() => { if (!cancelled) setDatesError(true) })
    return () => { cancelled = true }
  }, [datesReady, selectedBabyId, revision])

  useEffect(() => {
    if (!selectedBabyId || !isFetchingRecords) return
    let cancelled = false
    void dedupeRequest(dayKey, () => fetchTimelineRecords(selectedBabyId, currentDateStr))
      .then(data => { if (!cancelled) setDay({ key: dayKey, records: data }) })
      .catch(() => { if (!cancelled) setDay({ key: dayKey, records: null }) })
    return () => { cancelled = true }
  }, [currentDateStr, dayKey, selectedBabyId, isFetchingRecords, revision])

  useEffect(() => {
    if (!selectedBabyId || !datesReady || isFetchingRecords || recordsError) return
    prefetchAdjacentDates(selectedBabyId, currentDateStr)
  }, [selectedBabyId, currentDateStr, datesReady, isFetchingRecords, recordsError, prefetchAdjacentDates])

  useEffect(() => {
    if (!selectedBabyId || !datesReady || !validDates.length || validDates.includes(currentDateStr)) return
    if (preserveInitialDate && selectedBabyId === initialSelectedBabyId && currentDateStr === initialDate) return
    const next = findAdjacentValidDate(validDates, currentDateStr, 'next') ?? findAdjacentValidDate(validDates, currentDateStr, 'prev')
    if (next) setCurrentDate(dateStringToBeijingDate(next))
  }, [currentDateStr, datesReady, initialDate, initialSelectedBabyId, preserveInitialDate, selectedBabyId, validDates])

  useLayoutEffect(() => {
    setDeleteTarget(null)
    setEditingRecord(null)
    setRecordMenuOpenId(null)
  }, [dayKey, canEdit, revision])

  useEffect(() => {
    if (!isCalendarOpen) {
      return
    }

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!datePickerWrapperRef.current) {
        return
      }

      const target = event.target
      if (target instanceof Node && !datePickerWrapperRef.current.contains(target)) {
        setIsCalendarOpen(false)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsCalendarOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('touchstart', handlePointerDown)
    document.addEventListener('keydown', handleEscape)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('touchstart', handlePointerDown)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [isCalendarOpen])

  const handleDeleteClick = useCallback((id: string, type: 'feeding' | 'health') => {
    setDeleteTarget({ id, type })
  }, [])

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || !selectedBabyId || !canEdit || deleting) return

    setDeleting(true)
    setActionError('')
    try {
      const encodedBabyId = encodeURIComponent(selectedBabyId)
      const endpoint = deleteTarget.type === 'feeding'
        ? `/api/feeding/${deleteTarget.id}?babyId=${encodedBabyId}`
        : `/api/health/${deleteTarget.id}?babyId=${encodedBabyId}`
      const response = await fetch(endpoint, { method: 'DELETE' })
      
      if (!mounted.current || notifyAccessFailure(response, selectedBabyId, () => {
        setWriteDenied(true)
        refresh()
      })) return
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null
        throw new Error(result?.error || '删除失败，请重试')
      }
      window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
    } catch (error) {
      console.error('删除失败:', error)
      if (mounted.current) setActionError(error instanceof Error ? error.message : '删除失败，请重试')
    } finally {
      if (mounted.current) {
        setDeleting(false)
        setDeleteTarget(null)
      }
    }
  }

  const handleEditStart = useCallback((record: TimelineRecord) => {
    if (record.recordType === 'health' && record.visitKey) return
    setEditError('')
    setEditingRecord(record)
  }, [])

  const handleEditCancel = useCallback(() => {
    setEditError('')
    setEditingRecord(null)
  }, [])

  const handleEditSave = async (data: Record<string, unknown>) => {
    if (!editingRecord || !selectedBabyId || !canEdit || editingRecord.babyId !== selectedBabyId) return
    if (editingRecord.recordType === 'health' && editingRecord.visitKey) return

    setSaving(true)
    setEditError('')
    try {
      const isFeeding = editingRecord.recordType === 'feeding'
      const encodedBabyId = encodeURIComponent(selectedBabyId)
      const endpoint = isFeeding
        ? `/api/feeding/${editingRecord.id}?babyId=${encodedBabyId}`
        : `/api/health/${editingRecord.id}?babyId=${encodedBabyId}`
      
      const response = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, expectedUpdatedAt: editingRecord.updatedAt })
      })

      if (!mounted.current || notifyAccessFailure(response, selectedBabyId, () => {
        setWriteDenied(true)
        refresh()
      })) return
      if (response.ok) {
        setEditingRecord(null)
        setEditError('')
        window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      } else {
        const err = await response.json().catch(() => null) as { error?: string } | null
        setEditError(err?.error || '保存失败，请重试')
      }
    } catch (error) {
      console.error('更新失败:', error)
      if (mounted.current) setEditError('保存失败，请重试')
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const goToPreviousDay = useCallback(() => {
    const previousDateStr = findAdjacentValidDate(validDates, currentDateStr, 'prev')
    if (!previousDateStr) {
      return
    }

    if (selectedBabyId) {
      prefetchDate(selectedBabyId, previousDateStr)
    }

    setCurrentDate(dateStringToBeijingDate(previousDateStr))
  }, [currentDateStr, prefetchDate, selectedBabyId, validDates])

  const goToNextDay = useCallback(() => {
    const nextDateStr = findAdjacentValidDate(validDates, currentDateStr, 'next')
    if (!nextDateStr) {
      return
    }

    if (selectedBabyId) {
      prefetchDate(selectedBabyId, nextDateStr)
    }

    setCurrentDate(dateStringToBeijingDate(nextDateStr))
  }, [currentDateStr, prefetchDate, selectedBabyId, validDates])

  const handleCalendarDateChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const nextDateStr = event.target.value
    if (!nextDateStr || nextDateStr === currentDateStr) {
      return
    }
    if (!validDates.includes(nextDateStr)) {
      setCalendarHint(`${nextDateStr} 暂无记录，请从下方有记录的日期中选择`)
      return
    }

    setCalendarHint('')
    if (selectedBabyId) {
      prefetchAdjacentDates(selectedBabyId, nextDateStr)
    }

    setCurrentDate(dateStringToBeijingDate(nextDateStr))
    setIsCalendarOpen(false)
  }, [currentDateStr, prefetchAdjacentDates, selectedBabyId, validDates])

  const openCalendarPicker = useCallback(() => {
    setCalendarHint('')
    setIsCalendarOpen(prev => !prev)
  }, [])

  const formatDateLabel = (date: Date) => {
    const value = getBeijingDateStr(date)
    if (value === getBeijingDateStr(new Date())) return '今天'
    if (value === getBeijingDaysAgoStr(1)) return '昨天'
    return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'long' }).format(date)
  }

  const categoryCounts = useMemo(() => {
    const counts: Record<TimelineCategory, number> = {
      all: records.length + dayObservations.length,
      feeding: 0,
      sleep: 0,
      diaper: 0,
      health: dayObservations.length,
    }
    for (const record of records) {
      counts[getRecordCategory(record)] += 1
    }
    return counts
  }, [records, dayObservations.length])

  const filteredRecords = useMemo(() => {
    if (activeCategory === 'all') return records
    return records.filter((record) => getRecordCategory(record) === activeCategory)
  }, [records, activeCategory])

  const feedingIntervalById = useMemo(() => {
    const map = new Map<string, string>()
    const milkFeedings = records
      .filter(isMilkFeedingRecord)
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())

    for (let index = 1; index < milkFeedings.length; index += 1) {
      const prevMs = new Date(milkFeedings[index - 1].startTime).getTime()
      const currMs = new Date(milkFeedings[index].startTime).getTime()
      const diffMinutes = Math.round((currMs - prevMs) / 60_000)
      if (diffMinutes > 0) {
        map.set(milkFeedings[index].id, formatDurationChinese(diffMinutes, true))
      }
    }
    return map
  }, [records])

  const groupedRecords = useMemo(() => {
    const overnight: TimelineRecord[] = []
    const evening: TimelineRecord[] = []
    const afternoon: TimelineRecord[] = []
    const morning: TimelineRecord[] = []
    const earlyMorning: TimelineRecord[] = []

    filteredRecords.forEach(record => {
      let time: string
      if (record.recordType === 'feeding') {
        time = (record as FeedingRecord).startTime
      } else {
        const healthRecord = record as HealthRecord
        time = getSleepRecordDisplayTime(healthRecord, currentDateStr)
        if (healthRecord.type === 'SLEEP' && !healthRecord.sleepEndTime && getBeijingDateStr(time) < currentDateStr) {
          overnight.push(record)
          return
        }
      }
      const hour = getBeijingHour(time)
      if (hour >= 18) {
        evening.push(record)
      } else if (hour >= 12) {
        afternoon.push(record)
      } else if (hour >= 6) {
        morning.push(record)
      } else {
        earlyMorning.push(record)
      }
    })

    return { overnight, evening, afternoon, morning, earlyMorning }
  }, [filteredRecords, currentDateStr])

  const { timelineSummary, sleep } = useMemo(() => {
    const feedingRecords = records.filter((record): record is FeedingRecord => record.recordType === 'feeding')
    const healthRecords = records.filter((record): record is HealthRecord => record.recordType === 'health')
    const usePreloadedSleep = revision === 0 && initialSleepSourceRecords && selectedBabyId === initialSelectedBabyId && currentDateStr === initialDate
    const summary = usePreloadedSleep
      ? summarizeDayMetrics(feedingRecords, healthRecords, currentDateStr, { sleepSourceRecords: initialSleepSourceRecords })
      : summarizeDayMetrics(feedingRecords, healthRecords, currentDateStr)
    const effectiveCycle = sleepCycleOverride?.key === dayKey ? sleepCycleOverride.cycle : summary.sleepCycle

    return { timelineSummary: summary, sleep: summarizeSleepCoverage(effectiveCycle ? [effectiveCycle] : []) }
  }, [records, currentDateStr, revision, initialSleepSourceRecords, selectedBabyId, initialSelectedBabyId, initialDate, sleepCycleOverride, dayKey])

  if (babyError) {
    return <div role="alert" className="py-12 text-center text-foreground-soft">
      宝宝列表读取失败，<button type="button" onClick={refresh} className="text-brand-600">重试</button>
    </div>
  }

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
          <h2 className="text-2xl font-bold text-foreground mb-2">还没有添加宝宝</h2>
          <p className="text-stone-600 mb-6">请先添加宝宝信息开始记录</p>
          <Link href="/settings" className="inline-flex items-center px-6 py-3 gradient-primary text-white rounded-button shadow-elevated hover:opacity-95 transition">
            添加宝宝
          </Link>
        </div>
      </div>
    )
  }

  const { overnight, evening, afternoon, morning, earlyMorning } = groupedRecords
  const previousValidDate = findAdjacentValidDate(validDates, currentDateStr, 'prev')
  const nextValidDate = findAdjacentValidDate(validDates, currentDateStr, 'next')
  const categoryTabs: { key: TimelineCategory; label: string }[] = [
    { key: 'all', label: '全部' },
    { key: 'feeding', label: '喂养' },
    { key: 'sleep', label: '睡眠' },
    { key: 'diaper', label: '尿布' },
    { key: 'health', label: '健康' },
  ]

  const selectedBaby = babies.find(baby => baby.id === selectedBabyId)
  const showReadOnlyBadge = selectedBaby?.role === 'VIEWER' || (writeDenied && selectedBabyId === initialSelectedBabyId)

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-3.5 space-y-3.5">
      {(babies.length > 1 || showReadOnlyBadge) && (
        <div className="flex items-center justify-between gap-2 text-sm text-foreground-soft">
          {babies.length > 1 ? (
            <select aria-label="切换宝宝" value={selectedBabyId ?? ''} onChange={event => onSelectBaby(event.target.value)}
              className="min-h-10 max-w-full rounded-xl border border-orange-100/80 bg-surface px-3 font-semibold shadow-card">
              {babies.map(baby => <option key={baby.id} value={baby.id}>{baby.name}{baby.role === 'VIEWER' ? ' · 只读' : ''}</option>)}
            </select>
          ) : (
            <span className="font-semibold text-foreground">{selectedBaby?.name}</span>
          )}
          {showReadOnlyBadge && <span className="shrink-0 rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-medium text-foreground-muted">只读</span>}
        </div>
      )}
      {actionError && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError('')} className="shrink-0 text-red-600 hover:underline">关闭</button>
        </div>
      )}

      <div className="bg-white rounded-card p-3 shadow-card border border-orange-100/80">
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={goToPreviousDay}
            onMouseEnter={() => {
              if (!selectedBabyId || !previousValidDate) return
              prefetchDate(selectedBabyId, previousValidDate)
            }}
            onFocus={() => {
              if (!selectedBabyId || !previousValidDate) return
              prefetchDate(selectedBabyId, previousValidDate)
            }}
            onTouchStart={() => {
              if (!selectedBabyId || !previousValidDate) return
              prefetchDate(selectedBabyId, previousValidDate)
            }}
            disabled={!previousValidDate}
            className={`mobile-touch-target inline-flex flex-shrink-0 items-center justify-center rounded-xl transition ${
              previousValidDate
                ? 'bg-orange-50/70 text-foreground hover:bg-orange-100/70'
                : 'cursor-not-allowed bg-stone-50 text-stone-300'
            }`}
          >
            <ChevronLeft size={22} />
          </button>
          <div ref={datePickerWrapperRef} className="relative min-w-0 flex-1 text-center">
            <div className="px-2 py-1">
              <h2 className="text-base font-bold text-foreground">{formatDateLabel(currentDate)}</h2>
              <button
                type="button"
                onClick={openCalendarPicker}
                className="mt-0.5 inline-flex rounded-lg px-2 py-0.5 text-xs text-stone-500 transition hover:bg-orange-50 hover:text-brand-600"
                aria-expanded={isCalendarOpen}
                aria-haspopup="dialog"
              >
                {currentDateStr.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1年$2月$3日')}
              </button>
            </div>

            {isCalendarOpen && (
              <div className="absolute left-1/2 top-full z-20 mt-2 w-full max-w-xs -translate-x-1/2 rounded-2xl border border-orange-100 bg-white p-3 text-left shadow-xl">
                <div className="mb-2">
                  <p className="text-sm font-semibold text-foreground">快捷切换日期</p>
                  <p className="mt-1 text-xs text-stone-500">只支持切换到已有记录的日期</p>
                </div>
                <input
                  type="date"
                  value={currentDateStr}
                  min={validDates[validDates.length - 1] || currentDateStr}
                  max={validDates[0] || currentDateStr}
                  onChange={handleCalendarDateChange}
                  list="timeline-valid-dates"
                  className="w-full rounded-xl border border-orange-200/80 bg-orange-50/40 px-3 py-2.5 text-sm text-foreground outline-none transition focus:border-brand-500 focus:bg-white"
                />
                {calendarHint && <p role="status" className="mt-1.5 text-xs text-amber-700">{calendarHint}</p>}
                <datalist id="timeline-valid-dates">
                  {validDates.map((dateStr) => (
                    <option key={dateStr} value={dateStr} />
                  ))}
                </datalist>
                <div className="mt-2 flex flex-wrap gap-2">
                  {validDates.slice(0, 6).map((dateStr) => (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => {
                        if (dateStr === currentDateStr) {
                          setIsCalendarOpen(false)
                          return
                        }
                        if (selectedBabyId) {
                          prefetchAdjacentDates(selectedBabyId, dateStr)
                        }
                        setCurrentDate(dateStringToBeijingDate(dateStr))
                        setIsCalendarOpen(false)
                      }}
                      className={`rounded-full px-3 py-1.5 text-xs transition ${
                        dateStr === currentDateStr
                          ? 'bg-brand-500 text-white'
                          : 'bg-orange-50 text-stone-600 hover:bg-orange-100'
                      }`}
                    >
                      {formatDateLabel(dateStringToBeijingDate(dateStr))}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <button
            onClick={goToNextDay}
            onMouseEnter={() => {
              if (!selectedBabyId || !nextValidDate) return
              prefetchDate(selectedBabyId, nextValidDate)
            }}
            onFocus={() => {
              if (!selectedBabyId || !nextValidDate) return
              prefetchDate(selectedBabyId, nextValidDate)
            }}
            onTouchStart={() => {
              if (!selectedBabyId || !nextValidDate) return
              prefetchDate(selectedBabyId, nextValidDate)
            }}
            disabled={!nextValidDate}
            className={`mobile-touch-target inline-flex flex-shrink-0 items-center justify-center rounded-xl transition ${
              nextValidDate
                ? 'bg-orange-50/70 text-foreground hover:bg-orange-100/70'
                : 'cursor-not-allowed bg-stone-50 text-stone-300'
            }`}
          >
            <ChevronRight size={22} />
          </button>
        </div>
      </div>

      {datesError && <div role="alert" className="text-sm text-foreground-soft">
        可选日期读取失败，<button type="button" onClick={refresh} className="text-brand-600">重试</button>
      </div>}
      {recordsError ? <div role="alert" className="py-8 text-center text-foreground-soft">
        当日记录读取失败，<button type="button" onClick={refresh} className="text-brand-600">重试</button>
      </div> : isFetchingRecords ? <div role="status" className="py-8 text-center text-foreground-soft">
        正在读取当日记录…
      </div> : <>
      <div className="bg-white rounded-card p-3 shadow-card border border-orange-100/80 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-foreground text-sm">当日概览</h3>
          <div className="flex items-center gap-1.5">
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                timelineSummary.adGiven
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                  : 'bg-stone-50 text-stone-400 border-stone-200/80'
              }`}
            >
              AD {timelineSummary.adGiven ? '已补' : '未记录'}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                timelineSummary.vitaminDGiven
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                  : 'bg-stone-50 text-stone-400 border-stone-200/80'
              }`}
            >
              维D {timelineSummary.vitaminDGiven ? '已补' : '未记录'}
            </span>
            {timelineSummary.solidFoodCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80">
                辅食 {timelineSummary.solidFoodCount}次
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-element bg-pink-50/50 border border-pink-100/80 px-2.5 py-2">
            <p className="text-[11px] font-semibold text-pink-600">母乳</p>
            <p className="text-lg font-extrabold text-foreground tabular-nums leading-tight mt-0.5">
              {timelineSummary.breastFeedingCount + timelineSummary.breastBottleCount}
              <span className="text-xs font-medium text-stone-500 ml-0.5">次</span>
            </p>
            <p className="text-[10px] text-stone-500 leading-tight mt-0.5 truncate">
              亲喂 {timelineSummary.breastFeedingCount}次
            </p>
            {timelineSummary.breastBottleCount > 0 && (
              <p className="text-[10px] text-pink-600/80 leading-tight">
                瓶喂 {timelineSummary.breastBottleCount}次 · {timelineSummary.totalBreastMilkAmount > 0
                  ? `已记录 ${timelineSummary.totalBreastMilkAmount}ml` : '未记录奶量'}
              </p>
            )}
          </div>
          <div className="rounded-element bg-sage-50/50 border border-sage-100/80 px-2.5 py-2">
            <p className="text-[11px] font-semibold text-sage-600">奶粉</p>
            <p className="text-lg font-extrabold text-foreground tabular-nums leading-tight mt-0.5">
              {timelineSummary.totalFormulaAmount > 0
                ? <>{timelineSummary.totalFormulaAmount}<span className="text-xs font-medium text-stone-500 ml-0.5">ml</span></>
                : timelineSummary.formulaCount > 0
                  ? <span className="text-xs font-medium">未记录奶量</span>
                  : <span className="text-sm font-medium text-stone-400">—</span>}
            </p>
            <p className="text-[10px] text-stone-500 leading-tight mt-0.5">
              {timelineSummary.formulaCount > 0 ? `配方奶 ${timelineSummary.formulaCount}次` : '暂无配方奶记录'}
            </p>
          </div>
          <div className="rounded-element bg-plum-50/50 border border-plum-100/80 px-2.5 py-2">
            <p className="text-[11px] font-semibold text-plum-600">已记录睡眠</p>
            <p className="text-lg font-extrabold text-foreground tabular-nums leading-tight mt-0.5">
              {sleep.napMinutes || sleep.nightMinutes
                ? formatDurationChinese(sleep.napMinutes + sleep.nightMinutes, true)
                : <span className="text-xs font-medium">暂无已结束睡段</span>}
            </p>
            <p className="text-[10px] text-stone-500 leading-tight mt-0.5">
              {sleep.nightMinutes ? `昨夜 ${formatDurationChinese(sleep.nightMinutes, true)}` : '未记录夜间睡眠'}
            </p>
            <p className="text-[10px] text-stone-400 leading-tight mt-0.5 tabular-nums">
              {sleep.napMinutes ? `${sleep.napCount} 次小睡 ${formatDurationChinese(sleep.napMinutes)}` : '未记录小睡'}
            </p>
            {(sleep.ongoingSleep || timelineSummary.activeOngoingSleep) && <p className="text-xs text-plum-600">睡眠进行中</p>}
          </div>
          <div className="rounded-element bg-amber-50/50 border border-amber-100/80 px-2.5 py-2">
            <p className="text-[11px] font-semibold text-amber-600">大小便</p>
            <p className="text-base font-extrabold text-foreground tabular-nums leading-tight mt-0.5">
              小便 {timelineSummary.peeCount} · 大便 {timelineSummary.poopCount}
            </p>
            <p className="text-[10px] text-stone-500 leading-tight mt-0.5">
              当日合计次数
            </p>
          </div>
        </div>
        {timelineSummary.milkMl !== null && timelineSummary.measuredBottleCount < timelineSummary.bottleCount && (
          <p className="text-xs text-foreground-soft">
            瓶喂 {timelineSummary.bottleCount} 次，仅 {timelineSummary.measuredBottleCount} 次记录奶量，合计 {timelineSummary.milkMl} ml。
          </p>
        )}
      </div>

      <div className="bg-white rounded-card shadow-card border border-orange-100/80">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-3 pb-1.5 border-b border-orange-100/60">
          <div className="flex items-center gap-1.5 overflow-x-auto mobile-scroll-row">
            {categoryTabs.map((tab) => {
              const isActive = activeCategory === tab.key
              const count = categoryCounts[tab.key]
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveCategory(tab.key)}
                  className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                    isActive
                      ? 'bg-brand-500 text-white shadow-sm'
                      : 'bg-orange-50/70 text-stone-600 hover:bg-orange-100/70'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`text-[10px] ${isActive ? 'text-white/90' : 'text-stone-400'}`}>
                    {count}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          {observationError && <div role="alert" className="px-3 py-2 text-sm text-foreground-soft">
            成长观察读取失败，<button type="button" onClick={refresh} className="text-brand-600">重试</button>
          </div>}
          {['all', 'health'].includes(activeCategory) && dayObservations.map(entry => (
            <div key={entry.id} className="mx-3 my-2 flex items-center justify-between gap-2 rounded-xl border border-sage-200/70 bg-sage-50 p-3 text-sm">
              <div className="min-w-0">
                <strong className="text-sage-800">{entry.first ? '首次观察' : '成长观察'} · {entry.title}</strong>
                {entry.description ? <span className="ml-1.5 text-foreground-soft">{entry.description}</span> : null}
              </div>
              {growthEnabled && selectedBabyId ? (
                <Link href={statsHref('growth', selectedBabyId, entry.age?.months)} className="shrink-0 text-xs font-semibold text-sage-700 hover:underline">
                  查看
                </Link>
              ) : null}
            </div>
          ))}
          {!filteredRecords.length && ['all', 'health'].includes(activeCategory) && (dayObservations.length > 0 || observationError || !observations) ? (
            !observationError && !observations ? <p role="status" className="py-4 text-center text-sm">正在读取成长观察…</p> : null
          ) : records.length === 0 && !dayObservations.length ? (
            <div className="text-center py-10 text-stone-500">
              <p>这一天没有记录</p>
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="text-center py-10 text-stone-500">
              <p className="text-sm">当前分类下没有记录</p>
              <button
                type="button"
                onClick={() => setActiveCategory('all')}
                className="mt-2 text-xs font-semibold text-brand-600 hover:text-brand-500"
              >
                查看全部 {records.length} 条记录
              </button>
            </div>
          ) : (
            <div>
              {([
                ['跨日睡眠', '前一日入睡', overnight],
                ['晚上', '18:00-23:59', evening],
                ['下午', '12:00-17:59', afternoon],
                ['上午', '06:00-11:59', morning],
                ['凌晨', '00:00-05:59', earlyMorning],
              ] as const).map(([label, timeRange, group]) => (
                <TimelineRecordSection key={label} label={label} timeRange={timeRange} records={group}
                  growthEnabled={growthEnabled}
                  viewingDateStr={currentDateStr} feedingIntervalById={feedingIntervalById} canEdit={canEdit}
                  onEdit={handleEditStart} onDelete={handleDeleteClick} menuOpenId={recordMenuOpenId} onMenuToggle={setRecordMenuOpenId} />
              ))}
            </div>
          )}
        </div>
      </div>

      {canEdit && recordMenuOpenId && (
        <div className="fixed inset-0 z-10" onClick={() => setRecordMenuOpenId(null)} />
      )}

      {canEdit && deleteTarget && (
        <ConfirmDialog
          title="确认删除"
          message="确定要删除这条记录吗？此操作不可恢复。"
          confirmLabel="删除"
          loadingLabel="删除中..."
          variant="danger"
          loading={deleting}
          onConfirm={handleDeleteConfirm}
          onCancel={() => { if (!deleting) setDeleteTarget(null) }}
        />
      )}

      {canEdit && editingRecord && (
        <TimelineEditRecordModal record={editingRecord} onSave={handleEditSave} onCancel={handleEditCancel} saving={saving} errorMessage={editError} />
      )}
      </>}
    </div>
  )
}
