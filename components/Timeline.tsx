'use client'

import { useState, useEffect, useCallback, useMemo, useRef, memo } from 'react'
import TimelineEditRecordModal from '@/components/TimelineEditRecordModal'
import RecordActionMenu from '@/components/RecordActionMenu'
import { formatBeijingTime, getBeijingHour, formatDurationChinese } from '@/lib/time'
import { getBeijingDateStr } from '@/lib/api-helpers'
import { buildSleepCycleDays } from '@/lib/sleep-trend'
import { dedupeRequest, invalidateRequestCache } from '@/lib/client-request-cache'
import type { PreloadedTimelineRecord } from '@/lib/server-timeline'
import type { PrimaryToothCode } from '@/lib/tooth-eruptions'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { getRecordIcon, getRecordTitle } from '@/lib/record-display'
import type { DisplayRecord } from '@/lib/record-display'

interface Baby {
  id: string
  name: string
}

interface FeedingRecord {
  id: string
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
  onSelectBaby: (id: string | null) => void
  initialBabies?: Baby[]
  initialSelectedBabyId?: string | null
  initialDate?: string
  preserveInitialDate?: boolean
  initialRecords?: PreloadedTimelineRecord[]
  initialValidDates?: string[]
}

function buildTimelineCacheKey(babyId: string, dateStr: string) {
  return `timeline:${babyId}:${dateStr}`
}

function buildTimelineDatesCacheKey(babyId: string) {
  return `timeline-dates:${babyId}`
}

function dateStringToBeijingDate(dateStr: string) {
  return new Date(`${dateStr}T12:00:00+08:00`)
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
  const dayStartMs = new Date(`${viewingDateStr}T00:00:00+08:00`).getTime()
  const dayEndMs = new Date(`${viewingDateStr}T23:59:59.999+08:00`).getTime()
  const startMs = new Date(record.sleepStartTime).getTime()
  if (startMs >= dayStartMs && startMs <= dayEndMs) {
    return record.sleepStartTime
  }
  return record.sleepEndTime ?? record.recordedAt
}

async function fetchTimelineRecords(babyId: string, dateStr: string) {
  const [feedingResponse, healthResponse] = await Promise.all([
    fetch(`/api/feeding?babyId=${babyId}&date=${dateStr}`),
    fetch(`/api/health?babyId=${babyId}&date=${dateStr}`),
  ])

  const feedingDataRaw = feedingResponse.ok ? await feedingResponse.json() : []
  const healthDataRaw = healthResponse.ok ? await healthResponse.json() : []
  const feedingData = Array.isArray(feedingDataRaw) ? feedingDataRaw : []
  const healthData = Array.isArray(healthDataRaw) ? healthDataRaw : []

  return [
    ...feedingData.map((r: FeedingRecord) => ({ ...r, recordType: 'feeding' as const })),
    ...healthData.map((r: HealthRecord) => ({ ...r, recordType: 'health' as const })),
  ].sort((a, b) => {
    const getTime = (rec: FeedingRecord | HealthRecord) => {
      if (rec.recordType === 'feeding') return new Date(rec.startTime).getTime()
      const hr = rec as HealthRecord
      return new Date(getSleepRecordDisplayTime(hr, dateStr)).getTime()
    }
    return getTime(b) - getTime(a)
  })
}

async function fetchTimelineValidDates(babyId: string) {
  const response = await fetch(`/api/timeline-dates?babyId=${babyId}`)
  if (!response.ok) {
    throw new Error('获取有效日期失败')
  }

  const data = await response.json()
  return Array.isArray(data) ? data.filter((item): item is string => typeof item === 'string') : []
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

function DeleteConfirmDialog({
  onConfirm, 
  onCancel 
}: { 
  onConfirm: () => void
  onCancel: () => void 
}) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 px-4">
      <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl">
        <h3 className="text-lg font-bold text-foreground mb-2">确认删除</h3>
        <p className="text-foreground-soft mb-6">确定要删除这条记录吗？此操作不可恢复。</p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 px-4 bg-surface-sunken text-foreground-soft font-medium rounded-lg hover:bg-surface-deep transition"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 py-2.5 px-4 bg-red-500 text-white font-medium rounded-lg hover:bg-red-600 transition"
          >
            删除
          </button>
        </div>
      </div>
    </div>
  )
}

const TimelineRecordItem = memo(function TimelineRecordItem({
  record,
  viewingDateStr,
  intervalLabel,
  onEdit,
  onDelete,
  menuOpenId,
  onMenuToggle,
}: {
  record: TimelineRecord
  viewingDateStr: string
  intervalLabel?: string | null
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
              {getRecordTitle(record as DisplayRecord)}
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
        </div>
      </div>
      <div className="shrink-0">
        <RecordActionMenu
          open={isMenuOpen}
          onOpenChange={(open) => onMenuToggle(open ? record.id : null)}
          onEdit={() => onEdit(record)}
          onDelete={() => onDelete(record.id, isFeeding ? 'feeding' : 'health')}
          ariaLabel={`${getRecordTitle(record as DisplayRecord)}操作`}
        />
      </div>
    </div>
  )
})

const TimelineRecordSection = memo(function TimelineRecordSection({
  label,
  timeRange,
  records,
  viewingDateStr,
  feedingIntervalById,
  onEdit,
  onDelete,
  menuOpenId,
  onMenuToggle,
}: {
  label: string
  timeRange: string
  records: TimelineRecord[]
  viewingDateStr: string
  feedingIntervalById: Map<string, string>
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
            key={record.id}
            record={record}
            viewingDateStr={viewingDateStr}
            intervalLabel={feedingIntervalById.get(record.id) ?? null}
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
  selectedBabyId,
  onSelectBaby,
  initialBabies = [],
  initialSelectedBabyId = null,
  initialDate,
  preserveInitialDate = false,
  initialRecords = [],
  initialValidDates = [],
}: Props) {
  const [babies, setBabies] = useState<Baby[]>(initialBabies)
  const [records, setRecords] = useState<TimelineRecord[]>(initialRecords)
  const [validDates, setValidDates] = useState<string[]>(initialValidDates)
  const [loading, setLoading] = useState(initialBabies.length === 0)
  const [isFetchingRecords, setIsFetchingRecords] = useState(false)
  const [currentDate, setCurrentDate] = useState(() => (
    initialDate ? new Date(`${initialDate}T12:00:00+08:00`) : new Date()
  ))
  const [isCalendarOpen, setIsCalendarOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; type: 'feeding' | 'health' } | null>(null)
  const [editingRecord, setEditingRecord] = useState<TimelineRecord | null>(null)
  const [recordMenuOpenId, setRecordMenuOpenId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [activeCategory, setActiveCategory] = useState<TimelineCategory>('all')
  const latestRequestKeyRef = useRef<string | null>(null)
  const datePickerWrapperRef = useRef<HTMLDivElement | null>(null)
  const calendarInputRef = useRef<HTMLInputElement | null>(null)
  const [freshFetch] = useState(() => {
    if (typeof window !== 'undefined') {
      const savedTs = window.sessionStorage.getItem('record_saved_ts')
      if (savedTs && Date.now() - Number(savedTs) < 10000) {
        return true
      }
    }
    return false
  })
  const currentDateStr = getBeijingDateStr(currentDate)
  const hasInitialRecords = !freshFetch && !!initialDate && selectedBabyId === initialSelectedBabyId && currentDateStr === initialDate
  const hasInitialValidDates = !freshFetch && selectedBabyId === initialSelectedBabyId

  // If a record was just saved, invalidate cache to ensure fresh API responses
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedTs = window.sessionStorage.getItem('record_saved_ts')
      if (savedTs && Date.now() - Number(savedTs) < 10000) {
        invalidateRequestCache()
      }
    }
  }, [])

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
        if (data.length > 0 && !selectedBabyId) {
          onSelectBaby(data[0].id)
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
  }, [selectedBabyId, onSelectBaby])

  const fetchRecordsForDate = useCallback(async (
    babyId: string,
    dateStr: string,
    options?: { applyResult?: boolean; background?: boolean }
  ) => {
    const cacheKey = buildTimelineCacheKey(babyId, dateStr)
    const shouldApplyResult = options?.applyResult ?? true
    const isBackground = options?.background ?? false
    const requestKey = `${babyId}:${dateStr}`

    if (shouldApplyResult && !isBackground) {
      latestRequestKeyRef.current = requestKey
      setIsFetchingRecords(true)
    }

    try {
      const allRecords = await dedupeRequest(cacheKey, () => fetchTimelineRecords(babyId, dateStr))
      if (shouldApplyResult && latestRequestKeyRef.current === requestKey) {
        setRecords(allRecords)
      }
      return allRecords
    } catch (error) {
      console.error('获取记录失败:', error)
      return null
    } finally {
      if (shouldApplyResult && !isBackground && latestRequestKeyRef.current === requestKey) {
        setIsFetchingRecords(false)
      }
    }
  }, [])

  const fetchValidDates = useCallback(async (babyId: string) => {
    try {
      const cacheKey = buildTimelineDatesCacheKey(babyId)
      const data = await dedupeRequest(cacheKey, () => fetchTimelineValidDates(babyId))
      setValidDates(data)
      return data
    } catch (error) {
      console.error('获取有效日期失败:', error)
      setValidDates([])
      return []
    }
  }, [])

  const syncDateToNearestValid = useCallback(async (babyId: string, nextValidDates?: string[]) => {
    const availableDates = nextValidDates ?? validDates
    if (availableDates.length === 0) {
      setRecords([])
      return
    }

    if (availableDates.includes(currentDateStr)) {
      return
    }

    const newerDate = findAdjacentValidDate(availableDates, currentDateStr, 'next')
    const olderDate = findAdjacentValidDate(availableDates, currentDateStr, 'prev')
    const targetDateStr = newerDate ?? olderDate ?? availableDates[0]

    if (!targetDateStr || targetDateStr === currentDateStr) {
      return
    }

    setCurrentDate(dateStringToBeijingDate(targetDateStr))
    await fetchRecordsForDate(babyId, targetDateStr)
  }, [currentDateStr, fetchRecordsForDate, validDates])

  const prefetchDate = useCallback((babyId: string, dateStr: string) => {
    void fetchRecordsForDate(babyId, dateStr, { applyResult: false, background: true })
  }, [fetchRecordsForDate])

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
    if (initialBabies.length > 0) {
      setBabies(initialBabies)
      setLoading(false)
      if (!selectedBabyId) {
        onSelectBaby(initialBabies[0].id)
      }
      return
    }

    fetchBabies()
  }, [fetchBabies, initialBabies, onSelectBaby, selectedBabyId])

  useEffect(() => {
    if (!selectedBabyId) return

    if (hasInitialValidDates) {
      setValidDates(initialValidDates)
      return
    }

    void fetchValidDates(selectedBabyId)
  }, [fetchValidDates, hasInitialValidDates, initialValidDates, selectedBabyId])

  useEffect(() => {
    if (!selectedBabyId) return

    if (hasInitialRecords) {
      setRecords(initialRecords)
      prefetchAdjacentDates(selectedBabyId, currentDateStr)
      return
    }

    void fetchRecordsForDate(selectedBabyId, currentDateStr)
  }, [selectedBabyId, currentDateStr, hasInitialRecords, initialRecords, fetchRecordsForDate, prefetchAdjacentDates])

  useEffect(() => {
    if (!selectedBabyId || isFetchingRecords) return
    prefetchAdjacentDates(selectedBabyId, currentDateStr)
  }, [selectedBabyId, currentDateStr, isFetchingRecords, prefetchAdjacentDates])

  useEffect(() => {
    if (!selectedBabyId || isFetchingRecords) return
    if (preserveInitialDate && selectedBabyId === initialSelectedBabyId && currentDateStr === initialDate) return
    void syncDateToNearestValid(selectedBabyId)
  }, [currentDateStr, initialDate, initialSelectedBabyId, isFetchingRecords, preserveInitialDate, selectedBabyId, syncDateToNearestValid, validDates])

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
    if (!deleteTarget || !selectedBabyId) return

    try {
      const encodedBabyId = encodeURIComponent(selectedBabyId)
      const endpoint = deleteTarget.type === 'feeding'
        ? `/api/feeding/${deleteTarget.id}?babyId=${encodedBabyId}`
        : `/api/health/${deleteTarget.id}?babyId=${encodedBabyId}`
      const response = await fetch(endpoint, { method: 'DELETE' })
      
      if (response.ok) {
        invalidateRequestCache(`timeline:${selectedBabyId}:`)
        invalidateRequestCache(buildTimelineDatesCacheKey(selectedBabyId))
        const nextValidDates = await fetchValidDates(selectedBabyId)
        await syncDateToNearestValid(selectedBabyId, nextValidDates)
      }
    } catch (error) {
      console.error('删除失败:', error)
    } finally {
      setDeleteTarget(null)
    }
  }

  const handleEditStart = useCallback((record: TimelineRecord) => {
    setEditingRecord(record)
  }, [])

  const handleEditCancel = useCallback(() => {
    setEditingRecord(null)
  }, [])

  const handleEditSave = async (data: Record<string, unknown>) => {
    if (!editingRecord || !selectedBabyId) return

    setSaving(true)
    try {
      const isFeeding = editingRecord.recordType === 'feeding'
      const encodedBabyId = encodeURIComponent(selectedBabyId)
      const endpoint = isFeeding
        ? `/api/feeding/${editingRecord.id}?babyId=${encodedBabyId}`
        : `/api/health/${editingRecord.id}?babyId=${encodedBabyId}`
      
      const response = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })

      if (response.ok) {
        setEditingRecord(null)
        invalidateRequestCache(`timeline:${selectedBabyId}:`)
        invalidateRequestCache(buildTimelineDatesCacheKey(selectedBabyId))
        const nextValidDates = await fetchValidDates(selectedBabyId)
        await syncDateToNearestValid(selectedBabyId, nextValidDates)
      } else {
        const err = await response.json()
        alert(err.error || '保存失败')
      }
    } catch (error) {
      console.error('更新失败:', error)
      alert('保存失败，请重试')
    } finally {
      setSaving(false)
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
    if (!nextDateStr || nextDateStr === currentDateStr || !validDates.includes(nextDateStr)) {
      return
    }

    if (selectedBabyId) {
      prefetchAdjacentDates(selectedBabyId, nextDateStr)
    }

    setCurrentDate(dateStringToBeijingDate(nextDateStr))
    setIsCalendarOpen(false)
  }, [currentDateStr, prefetchAdjacentDates, selectedBabyId, validDates])

  const openCalendarPicker = useCallback(() => {
    const input = calendarInputRef.current as (HTMLInputElement & { showPicker?: () => void }) | null
    if (!input) {
      setIsCalendarOpen(true)
      return
    }

    if (typeof input.showPicker === 'function') {
      input.showPicker()
      return
    }

    setIsCalendarOpen(true)
  }, [])

  const formatDateLabel = (date: Date) => {
    const value = getBeijingDateStr(date)
    if (value === getBeijingDateStr(new Date())) return '今天'
    if (value === getBeijingDateStr(new Date(Date.now() - 86400000))) return '昨天'
    return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'long' }).format(date)
  }

  const categoryCounts = useMemo(() => {
    const counts: Record<TimelineCategory, number> = {
      all: records.length,
      feeding: 0,
      sleep: 0,
      diaper: 0,
      health: 0,
    }
    for (const record of records) {
      counts[getRecordCategory(record)] += 1
    }
    return counts
  }, [records])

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

    return { evening, afternoon, morning, earlyMorning }
  }, [filteredRecords, currentDateStr])

  const timelineSummary = useMemo(() => {
    let breastFeedingCount = 0
    let breastBottleCount = 0
    let totalBreastMilkBottleAmount = 0
    let formulaCount = 0
    let totalFormulaAmount = 0
    let solidFoodCount = 0
    let peeCount = 0
    let poopCount = 0
    let adGiven = false
    let vitaminDGiven = false
    let sleepTotalMinutes = 0
    let sleepNightMinutes = 0
    let sleepDaytimeMinutes = 0
    let sleepCount = 0

    records.forEach((record) => {
      if (record.type === 'BREAST_MILK') {
        breastFeedingCount += 1
        return
      }

      if (record.type === 'BREAST_MILK_BOTTLE') {
        breastBottleCount += 1
        totalBreastMilkBottleAmount += (record as FeedingRecord).breastMilkAmount || 0
        return
      }

      if (record.type === 'FORMULA') {
        formulaCount += 1
        totalFormulaAmount += (record as FeedingRecord).formulaAmount || 0
        return
      }

      if (record.type === 'SOLID_FOOD') {
        solidFoodCount += 1
        return
      }

      if (record.type === 'DIAPER') {
        const diaperType = (record as HealthRecord).diaperType || ''
        if (diaperType === 'PEE' || diaperType === 'BOTH') {
          peeCount += 1
        }
        if (diaperType === 'POOP' || diaperType === 'BOTH') {
          poopCount += 1
        }
        return
      }

      if (record.type === 'AD_VITAMIN') {
        const healthRecord = record as HealthRecord
        if (healthRecord.adGiven) {
          adGiven = true
        }
        if (healthRecord.vitaminDGiven) {
          vitaminDGiven = true
        }
      }

    })

    // 与统计页同口径（醒来日）：昨夜整段夜睡 + 当天白天小睡
    const sleepCycleDay = buildSleepCycleDays(
      records
        .filter((record): record is HealthRecord & { sleepStartTime: string } => record.recordType === 'health' && record.type === 'SLEEP' && Boolean((record as HealthRecord).sleepStartTime))
        .map((record) => ({
          id: record.id,
          startTime: record.sleepStartTime,
          endTime: record.sleepEndTime ?? null,
          quality: record.sleepQuality ?? null,
          notes: record.notes ?? null,
        })),
    ).find(day => day.date === currentDateStr) ?? null
    sleepTotalMinutes = sleepCycleDay?.totalMinutes ?? 0
    sleepNightMinutes = sleepCycleDay?.nightMinutes ?? 0
    sleepDaytimeMinutes = sleepCycleDay?.daytimeMinutes ?? 0
    sleepCount = sleepCycleDay?.sleepCount ?? 0

    return {
      breastFeedingCount,
      breastBottleCount,
      totalBreastMilkBottleAmount,
      formulaCount,
      totalFormulaAmount,
      solidFoodCount,
      peeCount,
      poopCount,
      adGiven,
      vitaminDGiven,
      sleepTotalMinutes,
      sleepNightMinutes,
      sleepDaytimeMinutes,
      sleepCount,
    }
  }, [records, currentDateStr])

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

  const { evening, afternoon, morning, earlyMorning } = groupedRecords
  const previousValidDate = findAdjacentValidDate(validDates, currentDateStr, 'prev')
  const nextValidDate = findAdjacentValidDate(validDates, currentDateStr, 'next')
  const categoryTabs: { key: TimelineCategory; label: string }[] = [
    { key: 'all', label: '全部' },
    { key: 'feeding', label: '喂养' },
    { key: 'sleep', label: '睡眠' },
    { key: 'diaper', label: '尿布' },
    { key: 'health', label: '健康' },
  ]

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-3.5 space-y-3.5">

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
              <input
                ref={calendarInputRef}
                type="date"
                value={currentDateStr}
                min={validDates[validDates.length - 1] || currentDateStr}
                max={validDates[0] || currentDateStr}
                onChange={handleCalendarDateChange}
                list="timeline-valid-dates"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
              />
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
              AD {timelineSummary.adGiven ? '已补' : '未补'}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                timelineSummary.vitaminDGiven
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                  : 'bg-stone-50 text-stone-400 border-stone-200/80'
              }`}
            >
              维D {timelineSummary.vitaminDGiven ? '已补' : '未补'}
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
              <p className="text-[10px] text-pink-600/80 leading-tight truncate">
                瓶喂 {timelineSummary.breastBottleCount}次 · {timelineSummary.totalBreastMilkBottleAmount}ml
              </p>
            )}
          </div>
          <div className="rounded-element bg-sage-50/50 border border-sage-100/80 px-2.5 py-2">
            <p className="text-[11px] font-semibold text-sage-600">奶粉</p>
            <p className="text-lg font-extrabold text-foreground tabular-nums leading-tight mt-0.5">
              {timelineSummary.totalFormulaAmount}
              <span className="text-xs font-medium text-stone-500 ml-0.5">ml</span>
            </p>
            <p className="text-[10px] text-stone-500 leading-tight mt-0.5">
              共喂 {timelineSummary.formulaCount}次
            </p>
          </div>
          <div className="rounded-element bg-plum-50/50 border border-plum-100/80 px-2.5 py-2">
            <p className="text-[11px] font-semibold text-plum-600">睡眠</p>
            <p className="text-lg font-extrabold text-foreground tabular-nums leading-tight mt-0.5">
              {timelineSummary.sleepTotalMinutes > 0
                ? formatDurationChinese(timelineSummary.sleepTotalMinutes, true)
                : '0分'}
            </p>
            <p className="text-[10px] text-stone-500 leading-tight mt-0.5">
              共 {timelineSummary.sleepCount}段
            </p>
            <p className="text-[10px] text-stone-400 leading-tight mt-0.5 tabular-nums">
              昨夜 {timelineSummary.sleepNightMinutes ? formatDurationChinese(timelineSummary.sleepNightMinutes, true) : '—'}
              <span className="text-stone-300"> · </span>
              小睡 {timelineSummary.sleepDaytimeMinutes ? formatDurationChinese(timelineSummary.sleepDaytimeMinutes, true) : '—'}
            </p>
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
          {isFetchingRecords && (
            <div className="inline-flex items-center gap-1.5 text-xs text-brand-500">
              <span className="inline-block h-2 w-2 rounded-full bg-brand-500 animate-pulse" />
              加载中...
            </div>
          )}
        </div>

        <div className={isFetchingRecords ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
          {records.length === 0 ? (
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
              <TimelineRecordSection label="晚上" timeRange="18:00-23:59" records={evening} viewingDateStr={currentDateStr} feedingIntervalById={feedingIntervalById} onEdit={handleEditStart} onDelete={handleDeleteClick} menuOpenId={recordMenuOpenId} onMenuToggle={setRecordMenuOpenId} />
              <TimelineRecordSection label="下午" timeRange="12:00-17:59" records={afternoon} viewingDateStr={currentDateStr} feedingIntervalById={feedingIntervalById} onEdit={handleEditStart} onDelete={handleDeleteClick} menuOpenId={recordMenuOpenId} onMenuToggle={setRecordMenuOpenId} />
              <TimelineRecordSection label="上午" timeRange="06:00-11:59" records={morning} viewingDateStr={currentDateStr} feedingIntervalById={feedingIntervalById} onEdit={handleEditStart} onDelete={handleDeleteClick} menuOpenId={recordMenuOpenId} onMenuToggle={setRecordMenuOpenId} />
              <TimelineRecordSection label="凌晨" timeRange="00:00-05:59" records={earlyMorning} viewingDateStr={currentDateStr} feedingIntervalById={feedingIntervalById} onEdit={handleEditStart} onDelete={handleDeleteClick} menuOpenId={recordMenuOpenId} onMenuToggle={setRecordMenuOpenId} />
            </div>
          )}
        </div>
      </div>

      {recordMenuOpenId && (
        <div className="fixed inset-0 z-10" onClick={() => setRecordMenuOpenId(null)} />
      )}

      {deleteTarget && (
        <DeleteConfirmDialog onConfirm={handleDeleteConfirm} onCancel={() => setDeleteTarget(null)} />
      )}

      {editingRecord && (
        <TimelineEditRecordModal record={editingRecord} onSave={handleEditSave} onCancel={handleEditCancel} saving={saving} />
      )}
    </div>
  )
}
