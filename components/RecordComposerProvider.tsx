'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Moon,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import AdaptiveDialog from '@/components/AdaptiveDialog'
import RecordComposerEditor from '@/components/record-composer/RecordComposerEditor'
import { getBeijingNow, getBeijingToday, toBeijingDatetimeLocal, toBeijingISO } from '@/lib/time'
import { invalidateRecordRelatedCaches } from '@/lib/cache-helpers'
import { findActiveOngoingSleep } from '@/lib/sleep-trend'
import {
  clearPrivateBrowserState,
  getActiveTimerStorageKey,
} from '@/lib/client-cache'
import {
  createComposerDraft,
  getComposerTypeFromQuery,
  getRecordTypeMeta,
  recordTypeGroups,
  toneClasses,
  type ActiveRecordTimer,
  type BabyOption,
  type ComposerDraft,
  type ComposerRecordType,
  type DraftPatch,
  type SavedRecord,
} from '@/components/record-composer/record-types'

interface OpenComposerOptions {
  patch?: DraftPatch
  scope?: 'feeding' | 'health'
}

interface FinishSleepOptions {
  recordId: string
  babyId: string
  startTime: string
}

interface RecordComposerContextValue {
  isOpen: boolean
  openComposer: (type?: ComposerRecordType | null, options?: OpenComposerOptions) => void
  openFinishSleep: (options: FinishSleepOptions) => void
  closeComposer: () => void
}

const RecordComposerContext = createContext<RecordComposerContextValue | null>(null)
const SAVED_RECORD_TOAST_DURATION_MS = 3000

export function useRecordComposer() {
  const context = useContext(RecordComposerContext)
  if (!context) throw new Error('useRecordComposer must be used within RecordComposerProvider')
  return context
}

const TIMER_BAR_COLLAPSED_KEY = 'baby-feed:timer-bar-collapsed'

function formatTimer(totalSeconds: number) {
  const seconds = Math.max(0, totalSeconds)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}

function parseStoredActiveTimer(value: string): ActiveRecordTimer | null {
  const parsed = JSON.parse(value) as Record<string, unknown>
  if (
    (parsed.kind !== 'breast' && parsed.kind !== 'sleep')
    || typeof parsed.babyId !== 'string'
    || typeof parsed.startedAt !== 'number'
  ) return null
  if (parsed.kind === 'breast') {
    if (
      (parsed.side !== 'left' && parsed.side !== 'right')
      || typeof parsed.leftSeconds !== 'number'
      || typeof parsed.rightSeconds !== 'number'
    ) return null
  } else if (parsed.recordId !== undefined && typeof parsed.recordId !== 'string') {
    return null
  }
  return parsed as unknown as ActiveRecordTimer
}

export function RecordComposerProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { data: session, status } = useSession()
  const userId = session?.user?.id ?? null
  const [isOpen, setIsOpen] = useState(false)
  const [selectedType, setSelectedType] = useState<ComposerRecordType | null>(null)
  const [babies, setBabies] = useState<BabyOption[]>([])
  const [defaultBabyId, setDefaultBabyId] = useState('')
  const [babiesLoading, setBabiesLoading] = useState(false)
  const [babiesError, setBabiesError] = useState('')
  const [drafts, setDrafts] = useState<Partial<Record<ComposerRecordType, ComposerDraft>>>({})
  const [savedRecord, setSavedRecord] = useState<SavedRecord | null>(null)
  const [toastError, setToastError] = useState('')
  const [undoing, setUndoing] = useState(false)
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false)
  const [launcherScope, setLauncherScope] = useState<'feeding' | 'health' | null>(null)
  const [ownedActiveTimer, setOwnedActiveTimer] = useState<{ userId: string; timer: ActiveRecordTimer } | null>(null)
  const [timerNow, setTimerNow] = useState(() => Date.now())
  const [sleepTimerBusy, setSleepTimerBusy] = useState(false)
  const [timerBarCollapsed, setTimerBarCollapsed] = useState(false)
  const [sleepTimerError, setSleepTimerError] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)
  const discardDialogRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const discardPreviousFocusRef = useRef<HTMLElement | null>(null)
  const routeOpenedRef = useRef(false)
  const babiesRequestInFlightRef = useRef(false)
  const previousUserIdRef = useRef<string | null>(null)
  const persistedTimerUserIdRef = useRef<string | null>(null)
  const activeTimer = ownedActiveTimer?.userId === userId ? ownedActiveTimer.timer : null

  const setActiveTimer = useCallback((
    next: ActiveRecordTimer | null | ((current: ActiveRecordTimer | null) => ActiveRecordTimer | null),
  ) => {
    if (!userId) {
      setOwnedActiveTimer(null)
      return
    }
    setOwnedActiveTimer(current => {
      const currentTimer = current?.userId === userId ? current.timer : null
      const resolved = typeof next === 'function' ? next(currentTimer) : next
      return resolved ? { userId, timer: resolved } : null
    })
  }, [userId])

  useEffect(() => {
    const previousUserId = previousUserIdRef.current
    if (
      (previousUserId && previousUserId !== userId)
      || (!userId && status === 'unauthenticated')
    ) clearPrivateBrowserState()
    previousUserIdRef.current = userId

    setIsOpen(false)
    setSelectedType(null)
    setBabies([])
    setDefaultBabyId('')
    setDrafts({})
    setSavedRecord(null)
    setToastError('')
    setShowDiscardConfirm(false)
    setActiveTimer(null)
    if (!userId) return

    try {
      window.localStorage.removeItem('baby-feed:record-composer-recents')
      window.localStorage.removeItem('baby-feed:record-composer-active-timer')
      const storedTimer = window.localStorage.getItem(getActiveTimerStorageKey(userId))
      if (storedTimer) {
        const parsedTimer = parseStoredActiveTimer(storedTimer)
        if (parsedTimer) setOwnedActiveTimer({ userId, timer: parsedTimer })
        else window.localStorage.removeItem(getActiveTimerStorageKey(userId))
      }
    } catch (error) {
      console.error('恢复记录面板状态失败:', error)
    }
  }, [setActiveTimer, status, userId])

  useEffect(() => {
    const previousOwner = persistedTimerUserIdRef.current
    try {
      if (previousOwner && previousOwner !== ownedActiveTimer?.userId) {
        window.localStorage.removeItem(getActiveTimerStorageKey(previousOwner))
      }
      if (ownedActiveTimer) {
        window.localStorage.setItem(
          getActiveTimerStorageKey(ownedActiveTimer.userId),
          JSON.stringify(ownedActiveTimer.timer),
        )
      }
      persistedTimerUserIdRef.current = ownedActiveTimer?.userId ?? null
    } catch (error) {
      console.error('保存计时状态失败:', error)
    }
  }, [ownedActiveTimer])

  useEffect(() => {
    if (!activeTimer) return
    setTimerNow(Date.now())
    const interval = window.setInterval(() => setTimerNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [activeTimer])

  useEffect(() => {
    document.body.dataset.activeTimer = activeTimer ? 'true' : 'false'
    return () => {
      delete document.body.dataset.activeTimer
    }
  }, [activeTimer])

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(TIMER_BAR_COLLAPSED_KEY) === '1') setTimerBarCollapsed(true)
    } catch (error) {
      console.error('恢复计时条状态失败:', error)
    }
  }, [])

  const updateTimerBarCollapsed = useCallback((collapsed: boolean) => {
    setTimerBarCollapsed(collapsed)
    try {
      window.sessionStorage.setItem(TIMER_BAR_COLLAPSED_KEY, collapsed ? '1' : '0')
    } catch (error) {
      console.error('保存计时条状态失败:', error)
    }
  }, [])

  const loadBabies = useCallback(async () => {
    if (babiesRequestInFlightRef.current) return
    babiesRequestInFlightRef.current = true
    setBabiesLoading(true)
    setBabiesError('')
    try {
      const [babiesResponse, profileResponse] = await Promise.all([
        fetch('/api/babies'),
        fetch('/api/user/profile'),
      ])
      if (!babiesResponse.ok) throw new Error('宝宝信息加载失败')
      const babyList = await babiesResponse.json()
      const profile = profileResponse.ok ? await profileResponse.json() : null
      const normalized = Array.isArray(babyList)
        ? babyList.map((baby: { id: string; name: string }) => ({ id: baby.id, name: baby.name }))
        : []
      const nextDefault = normalized.some(baby => baby.id === profile?.activeBabyId)
        ? profile.activeBabyId
        : normalized[0]?.id || ''
      setBabies(normalized)
      setDefaultBabyId(nextDefault)
      setDrafts(current => {
        const next = { ...current }
        Object.entries(next).forEach(([key, draft]) => {
          if (draft && !draft.babyId) next[key as ComposerRecordType] = { ...draft, babyId: nextDefault }
        })
        return next
      })
    } catch (error) {
      setBabiesError(error instanceof Error ? error.message : '宝宝信息加载失败')
    } finally {
      babiesRequestInFlightRef.current = false
      setBabiesLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'authenticated' && babies.length === 0) void loadBabies()
  }, [babies.length, loadBabies, status])

  useEffect(() => {
    if (isOpen && status === 'authenticated') void loadBabies()
  }, [isOpen, loadBabies, status])

  const syncOngoingSleepFromServer = useCallback(async (targetBabyId: string) => {
    if (!targetBabyId || status !== 'authenticated') return
    try {
      const today = getBeijingToday()
      const response = await fetch(`/api/health?babyId=${encodeURIComponent(targetBabyId)}&type=SLEEP&date=${today}`)
      if (!response.ok) return
      const records = await response.json()
      if (!Array.isArray(records)) return

      const active = findActiveOngoingSleep(
        records
          .filter((item: { sleepStartTime?: string | null }) => Boolean(item.sleepStartTime))
          .map((item: { id: string; sleepStartTime: string; sleepEndTime?: string | null }) => ({
            id: item.id,
            startTime: item.sleepStartTime,
            endTime: item.sleepEndTime ?? null,
          })),
      )

      setActiveTimer(current => {
        // 不干扰正在进行的亲喂计时
        if (current?.kind === 'breast') return current
        if (active) {
          const startedAt = new Date(active.startTime).getTime()
          if (
            current?.kind === 'sleep'
            && current.babyId === targetBabyId
            && current.recordId === active.id
            && current.startedAt === startedAt
          ) {
            return current
          }
          return {
            kind: 'sleep',
            babyId: targetBabyId,
            startedAt,
            recordId: active.id,
          }
        }
        // 服务端已无进行中睡眠：自动清理与服务端绑定的旧计时条（如另一台设备或 AI Agent 已结束睡眠）
        if (current?.kind === 'sleep' && current.babyId === targetBabyId && current.recordId) {
          return null
        }
        return current
      })
    } catch (error) {
      console.error('同步进行中睡眠失败:', error)
    }
  }, [setActiveTimer, status])

  useEffect(() => {
    if (status !== 'authenticated' || !defaultBabyId) return
    void syncOngoingSleepFromServer(defaultBabyId)

    const handleRecordsUpdated = () => {
      void syncOngoingSleepFromServer(defaultBabyId)
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncOngoingSleepFromServer(defaultBabyId)
      }
    }
    window.addEventListener('baby-feed:records-updated', handleRecordsUpdated)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('baby-feed:records-updated', handleRecordsUpdated)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [defaultBabyId, status, syncOngoingSleepFromServer])

  const ensureDraft = useCallback((type: ComposerRecordType, patch?: DraftPatch) => {
    setDrafts(current => {
      const existing = current[type] ?? createComposerDraft(defaultBabyId || babies[0]?.id || '', getBeijingNow())
      return {
        ...current,
        [type]: {
          ...existing,
          ...patch,
          dirty: existing.dirty,
        },
      }
    })
  }, [babies, defaultBabyId])

  const openComposer = useCallback((type: ComposerRecordType | null = null, options?: OpenComposerOptions) => {
    setSavedRecord(null)
    setToastError('')
    setShowDiscardConfirm(false)
    setLauncherScope(options?.scope ?? null)
    setSelectedType(type)
    if (type) ensureDraft(type, options?.patch)
    setIsOpen(true)
  }, [ensureDraft])

  useEffect(() => {
    if (status !== 'authenticated' || pathname !== '/add') {
      routeOpenedRef.current = false
      return
    }
    if (routeOpenedRef.current) return
    routeOpenedRef.current = true
    const queryType = getComposerTypeFromQuery(new URLSearchParams(window.location.search).get('type'))
    openComposer(queryType)
  }, [openComposer, pathname, status])

  const closeImmediately = useCallback(() => {
    setIsOpen(false)
    setSelectedType(null)
    setShowDiscardConfirm(false)
    window.setTimeout(() => previousFocusRef.current?.focus(), 0)
    if (pathname === '/add') router.replace('/')
  }, [pathname, router])

  const openBabySettings = useCallback(() => {
    setIsOpen(false)
    setSelectedType(null)
    setShowDiscardConfirm(false)
    window.setTimeout(() => previousFocusRef.current?.focus(), 0)
    if (pathname === '/add') router.replace('/settings')
    else router.push('/settings')
  }, [pathname, router])

  const closeComposer = useCallback(() => {
    if (selectedType && drafts[selectedType]?.dirty) {
      discardPreviousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setShowDiscardConfirm(true)
      return
    }
    closeImmediately()
  }, [closeImmediately, drafts, selectedType])

  const cancelDiscard = useCallback(() => {
    setShowDiscardConfirm(false)
    window.setTimeout(() => discardPreviousFocusRef.current?.focus(), 0)
  }, [])

  useEffect(() => {
    if (!isOpen) return
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.setTimeout(() => panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), 0)

    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [isOpen])

  useEffect(() => {
    if (!showDiscardConfirm) return
    window.setTimeout(() => discardDialogRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), 0)
  }, [showDiscardConfirm])

  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (showDiscardConfirm) cancelDiscard()
        else closeComposer()
        return
      }
      const focusRoot = showDiscardConfirm ? discardDialogRef.current : panelRef.current
      if (event.key !== 'Tab' || !focusRoot) return
      const focusable = Array.from(focusRoot.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [cancelDiscard, closeComposer, isOpen, showDiscardConfirm])

  useEffect(() => {
    if (!savedRecord || undoing || toastError) return
    const timeout = window.setTimeout(() => setSavedRecord(null), SAVED_RECORD_TOAST_DURATION_MS)
    return () => window.clearTimeout(timeout)
  }, [savedRecord, toastError, undoing])

  const updateDraft = useCallback((type: ComposerRecordType, patch: DraftPatch, markDirty = true) => {
    setDrafts(current => {
      const existing = current[type] ?? createComposerDraft(defaultBabyId || babies[0]?.id || '', getBeijingNow())
      return {
        ...current,
        [type]: { ...existing, ...patch, dirty: markDirty ? true : existing.dirty },
      }
    })
  }, [babies, defaultBabyId])

  const handleSaved = useCallback((record: SavedRecord) => {
    if (!selectedType) return
    if (selectedType === 'SLEEP') {
      setActiveTimer(current => (
        current?.kind === 'sleep' && current.babyId === record.babyId ? null : current
      ))
    }
    setDrafts(current => ({
      ...current,
      [selectedType]: createComposerDraft(defaultBabyId || babies[0]?.id || '', getBeijingNow()),
    }))
    setSavedRecord(record)
    setToastError('')
    setSleepTimerError('')
    closeImmediately()
    window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
    router.refresh()
  }, [babies, closeImmediately, defaultBabyId, router, selectedType, setActiveTimer])

  const startBreastTimer = useCallback((side: 'left' | 'right', babyId: string) => {
    if (activeTimer && !window.confirm('当前有一项计时正在进行。要结束它并开始新的亲喂计时吗？')) return
    setActiveTimer({ kind: 'breast', babyId, side, startedAt: Date.now(), leftSeconds: 0, rightSeconds: 0 })
  }, [activeTimer, setActiveTimer])

  const switchBreastSide = useCallback(() => {
    setActiveTimer(current => {
      if (!current || current.kind !== 'breast') return current
      const elapsed = Math.max(0, Math.floor((Date.now() - current.startedAt) / 1000))
      return {
        ...current,
        side: current.side === 'left' ? 'right' : 'left',
        startedAt: Date.now(),
        leftSeconds: current.leftSeconds + (current.side === 'left' ? elapsed : 0),
        rightSeconds: current.rightSeconds + (current.side === 'right' ? elapsed : 0),
      }
    })
  }, [setActiveTimer])

  const startSleepTimer = useCallback(async (babyId: string) => {
    if (!babyId || sleepTimerBusy) return
    if (activeTimer && !window.confirm('当前有一项计时正在进行。要结束它并开始睡眠计时吗？')) return
    setSleepTimerBusy(true)
    setSleepTimerError('')
    try {
      const nowLocal = getBeijingNow()
      const nowIso = toBeijingISO(nowLocal)
      const response = await fetch('/api/health', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          babyId,
          type: 'SLEEP',
          sleepStartTime: nowIso,
          recordedAt: nowIso,
        }),
      })
      const created = await response.json().catch(() => null)
      if (!response.ok || !created?.id) {
        throw new Error(created?.error || '开始睡眠失败，请重试')
      }
      const startedAt = created.sleepStartTime ? new Date(created.sleepStartTime).getTime() : Date.now()
      setActiveTimer({ kind: 'sleep', babyId, startedAt, recordId: created.id })
      invalidateRecordRelatedCaches(babyId)
      window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      router.refresh()
    } catch (error) {
      setSleepTimerError(error instanceof Error ? error.message : '开始睡眠失败，请重试')
    } finally {
      setSleepTimerBusy(false)
    }
  }, [activeTimer, router, setActiveTimer, sleepTimerBusy])

  const cancelSleepTimer = useCallback(async () => {
    if (!activeTimer || activeTimer.kind !== 'sleep' || sleepTimerBusy) return
    if (!window.confirm('确定取消本次入睡记录？未结束的入睡记录将被删除。')) return
    setSleepTimerBusy(true)
    setSleepTimerError('')
    try {
      if (activeTimer.recordId) {
        const response = await fetch(
          `/api/health/${activeTimer.recordId}?babyId=${encodeURIComponent(activeTimer.babyId)}`,
          { method: 'DELETE' },
        )
        if (!response.ok && response.status !== 404) {
          const result = await response.json().catch(() => null)
          throw new Error(result?.error || '取消失败，请重试')
        }
        invalidateRecordRelatedCaches(activeTimer.babyId)
        window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      }
      setActiveTimer(null)
      window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      router.refresh()
    } catch (error) {
      setSleepTimerError(error instanceof Error ? error.message : '取消失败，请重试')
    } finally {
      setSleepTimerBusy(false)
    }
  }, [activeTimer, router, setActiveTimer, sleepTimerBusy])

  const openFinishSleep = useCallback(({ recordId, babyId, startTime }: FinishSleepOptions) => {
    setSavedRecord(null)
    setToastError('')
    setSleepTimerError('')
    setShowDiscardConfirm(false)
    setLauncherScope(null)
    setSelectedType('SLEEP')
    const nowLocal = getBeijingNow()
    setDrafts(current => {
      const base = createComposerDraft(babyId, nowLocal)
      return {
        ...current,
        SLEEP: {
          ...base,
          babyId,
          editingRecordId: recordId,
          eventTime: nowLocal,
          sleepStartTime: toBeijingDatetimeLocal(startTime),
          sleepEndTime: nowLocal,
          dirty: false,
        },
      }
    })
    setIsOpen(true)
  }, [])

  const finishTimer = useCallback(() => {
    if (!activeTimer) return
    if (activeTimer.kind === 'breast') {
      const elapsed = Math.max(0, Math.floor((Date.now() - activeTimer.startedAt) / 1000))
      const leftSeconds = activeTimer.leftSeconds + (activeTimer.side === 'left' ? elapsed : 0)
      const rightSeconds = activeTimer.rightSeconds + (activeTimer.side === 'right' ? elapsed : 0)
      const patch: DraftPatch = {
        babyId: activeTimer.babyId,
        eventTime: toBeijingDatetimeLocal(new Date(activeTimer.startedAt - activeTimer.leftSeconds * 1000 - activeTimer.rightSeconds * 1000).toISOString()),
        leftBreastDuration: leftSeconds > 0 ? String(Math.max(1, Math.round(leftSeconds / 60))) : '',
        rightBreastDuration: rightSeconds > 0 ? String(Math.max(1, Math.round(rightSeconds / 60))) : '',
      }
      setSelectedType('BREAST_MILK')
      updateDraft('BREAST_MILK', patch)
      setActiveTimer(null)
      setIsOpen(true)
    } else {
      const nowLocal = getBeijingNow()
      setSelectedType('SLEEP')
      setDrafts(current => {
        const base = createComposerDraft(activeTimer.babyId, nowLocal)
        return {
          ...current,
          SLEEP: {
            ...base,
            babyId: activeTimer.babyId,
            editingRecordId: activeTimer.recordId ?? null,
            eventTime: nowLocal,
            sleepStartTime: toBeijingDatetimeLocal(new Date(activeTimer.startedAt).toISOString()),
            sleepEndTime: nowLocal,
            dirty: false,
          },
        }
      })
      // 绑定数据库的睡眠计时保留到真正保存后再清，避免误点关闭丢失计时条
      if (!activeTimer.recordId) {
        setActiveTimer(null)
      }
      setIsOpen(true)
    }
  }, [activeTimer, setActiveTimer, updateDraft])

  const handleUndo = async () => {
    if (!savedRecord || undoing) return
    setUndoing(true)
    setToastError('')
    try {
      const resource = savedRecord.kind === 'memo' ? 'memo' : savedRecord.kind
      const response = await fetch(
        `/api/${resource}/${savedRecord.id}?babyId=${encodeURIComponent(savedRecord.babyId)}`,
        { method: 'DELETE' },
      )
      if (!response.ok) {
        const result = await response.json().catch(() => null)
        throw new Error(result?.error || '撤销失败，请到时间轴中删除')
      }
      invalidateRecordRelatedCaches(savedRecord.babyId)
      window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      setSavedRecord(null)
      window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      router.refresh()
    } catch (error) {
      setToastError(error instanceof Error ? error.message : '撤销失败，请到时间轴中删除')
    } finally {
      setUndoing(false)
    }
  }

  const selectedDraft = selectedType
    ? drafts[selectedType] ?? createComposerDraft(defaultBabyId || babies[0]?.id || '', getBeijingNow())
    : null
  const selectedMeta = selectedType ? getRecordTypeMeta(selectedType) : null
  const selectedTone = selectedMeta ? toneClasses[selectedMeta.tone] : null
  const SelectedTypeIcon = selectedMeta?.icon
  const selectedBaby = selectedDraft
    ? babies.find(baby => baby.id === selectedDraft.babyId) ?? babies[0]
    : null
  const visibleRecordTypeGroups = launcherScope === 'feeding'
    ? recordTypeGroups.filter(group => group.label === '喂养')
    : launcherScope === 'health'
      ? recordTypeGroups.filter(group => group.label !== '喂养')
      : recordTypeGroups
  const launcherTitle = launcherScope === 'feeding'
    ? '喂养记录'
    : launcherScope === 'health'
      ? '健康记录'
      : '添加记录'

  const timerTitle = activeTimer?.kind === 'breast'
    ? '亲喂 · ' + (activeTimer.side === 'left' ? '左侧' : '右侧')
    : '宝宝正在睡'
  const timerElapsedSeconds = activeTimer
    ? Math.max(0, Math.floor((timerNow - activeTimer.startedAt) / 1000))
    : 0
  const timerAccent = activeTimer?.kind === 'breast'
    ? {
        icon: 'bg-pink-50 text-pink-600',
        border: 'border-pink-200/70',
        primary: 'bg-brand-500 hover:bg-brand-600 focus-visible:ring-brand-400',
      }
    : {
        icon: 'bg-plum-50 text-plum-600',
        border: 'border-plum-200/70',
        primary: 'bg-plum-600 hover:bg-plum-700 focus-visible:ring-plum-400',
      }

  const contextValue = useMemo(
    () => ({ isOpen, openComposer, openFinishSleep, closeComposer }),
    [closeComposer, isOpen, openComposer, openFinishSleep],
  )

  return (
    <RecordComposerContext.Provider value={contextValue}>
      {children}

      {activeTimer ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(6.5rem+env(safe-area-inset-bottom,0px))] z-[60] flex justify-end px-3 md:bottom-5 md:px-6">
          <div
            data-active-timer-bar=""
            className={'pointer-events-auto flex max-w-full items-center gap-1 rounded-full border bg-[color:var(--surface-glass)] p-1 shadow-card backdrop-blur-md ' + timerAccent.border}
          >
            <span aria-hidden="true" className={'flex h-10 w-10 shrink-0 items-center justify-center rounded-full ' + timerAccent.icon}>
              {activeTimer.kind === 'breast' ? <RotateCcw size={18} /> : <Moon size={18} />}
            </span>
            {timerBarCollapsed ? (
              <button
                type="button"
                onClick={() => updateTimerBarCollapsed(false)}
                aria-expanded={false}
                aria-label={timerTitle + '，已 ' + formatTimer(timerElapsedSeconds) + '，展开计时条'}
                title="展开计时条"
                className="min-h-10 rounded-full px-1.5 font-mono text-xs tabular-nums text-foreground-soft hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                {formatTimer(timerElapsedSeconds)}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openComposer(activeTimer.kind === 'breast' ? 'BREAST_MILK' : 'SLEEP')}
                  aria-label={timerTitle + '，已 ' + formatTimer(timerElapsedSeconds) + '，打开记录面板'}
                  className="min-h-10 max-w-[9.5rem] min-w-0 rounded-full px-1.5 py-0.5 text-left hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <span className="block truncate text-[10px] leading-tight text-foreground-muted">{timerTitle}</span>
                  <span className="block font-mono text-xs leading-tight tabular-nums text-foreground">{formatTimer(timerElapsedSeconds)}</span>
                </button>
                {activeTimer.kind === 'breast' ? (
                  <button
                    type="button"
                    onClick={switchBreastSide}
                    title="换到另一侧"
                    className="min-h-10 shrink-0 rounded-full px-2 text-[11px] font-medium text-foreground-soft hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    换侧
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={finishTimer}
                  className={'min-h-10 shrink-0 rounded-full px-3 text-xs font-semibold text-white focus-visible:outline-none focus-visible:ring-2 ' + timerAccent.primary}
                >
                  {activeTimer.kind === 'breast' ? '完成' : '醒了'}
                </button>
                <button
                  type="button"
                  onClick={() => updateTimerBarCollapsed(true)}
                  aria-expanded
                  aria-label="收起计时条"
                  title="收起计时条"
                  className="flex h-10 w-7 shrink-0 items-center justify-center rounded-full text-foreground-subtle hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <ChevronDown size={15} />
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}

      {isOpen ? (
        <AdaptiveDialog
          ref={panelRef}
          labelledBy="record-composer-title"
          onDismiss={closeComposer}
          overlay={showDiscardConfirm ? (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/35 p-5">
              <div ref={discardDialogRef} role="alertdialog" aria-modal="true" aria-labelledby="discard-title" aria-describedby="discard-description" className="w-full max-w-sm rounded-xl bg-white p-4 shadow-2xl">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600"><Trash2 size={18} /></div>
                  <h3 id="discard-title" className="text-lg font-semibold text-foreground">放弃这次填写？</h3>
                </div>
                <p id="discard-description" className="mt-2 text-sm leading-6 text-foreground-soft">关闭后，本次填写的内容将不会保存。</p>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button type="button" onClick={cancelDiscard} data-autofocus className="min-h-11 rounded-lg border border-border-strong text-sm font-semibold text-foreground-soft hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">继续填写</button>
                  <button type="button" onClick={() => {
                    if (selectedType) {
                      setDrafts(current => ({
                        ...current,
                        [selectedType]: createComposerDraft(defaultBabyId || babies[0]?.id || '', getBeijingNow()),
                      }))
                    }
                    closeImmediately()
                  }} className="min-h-11 rounded-lg bg-red-600 text-sm font-semibold text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">放弃并关闭</button>
                </div>
              </div>
            </div>
          ) : null}
        >
            <header className="flex min-h-16 items-center gap-2 border-b border-border-strong px-3 sm:px-5">
              {selectedType ? (
                <button type="button" onClick={() => setSelectedType(null)} aria-label="返回记录类型" data-autofocus className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground-soft hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  <ArrowLeft size={20} />
                </button>
              ) : null}
              {selectedMeta && selectedTone && SelectedTypeIcon ? (
                <>
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${selectedTone.soft}`} aria-hidden="true">
                    <SelectedTypeIcon size={20} className={selectedTone.icon} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 id="record-composer-title" className="truncate text-lg font-semibold text-foreground">{selectedMeta.label}</h2>
                    <p className="truncate text-sm text-foreground-soft">
                      <span className="font-medium text-foreground-soft">{selectedBaby?.name || '宝宝'}</span>
                      <span aria-hidden="true"> · </span>
                      {selectedMeta.description}
                    </p>
                  </div>
                </>
              ) : (
                <div className="min-w-0 flex-1">
                  <h2 id="record-composer-title" className="truncate text-lg font-semibold text-foreground">{launcherTitle}</h2>
                  <p className="truncate text-sm text-foreground-soft">{launcherScope ? '选择要添加的项目' : '刚刚发生了什么？'}</p>
                </div>
              )}
              <button type="button" onClick={closeComposer} aria-label="关闭记录面板" data-autofocus={!selectedType || undefined} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground-soft hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                <X size={21} />
              </button>
            </header>

            {babiesLoading ? (
              <div className="flex min-h-80 flex-1 items-center justify-center text-foreground-soft"><Loader2 size={24} className="mr-2 animate-spin" />正在准备记录面板...</div>
            ) : babiesError ? (
              <div className="flex min-h-80 flex-1 flex-col items-center justify-center px-6 text-center">
                <p className="font-medium text-foreground">{babiesError}</p>
                <button type="button" onClick={() => void loadBabies()} className="mt-4 min-h-11 rounded-button bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600">重新加载</button>
              </div>
            ) : babies.length === 0 ? (
              <div className="flex min-h-80 flex-1 flex-col items-center justify-center px-6 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Plus size={22} /></div>
                <p className="mt-4 font-semibold text-foreground">先添加宝宝信息</p>
                <p className="mt-1 text-sm text-foreground-soft">有宝宝资料后才能创建记录。</p>
                <button type="button" onClick={openBabySettings} className="mt-5 min-h-11 rounded-button gradient-primary px-4 text-sm font-semibold text-white shadow-elevated hover:opacity-95">前往设置</button>
              </div>
            ) : selectedType && selectedDraft ? (
              <RecordComposerEditor
                type={selectedType}
                babies={babies}
                draft={selectedDraft}
                timer={activeTimer}
                timerNow={timerNow}
                onChange={(patch, markDirty) => updateDraft(selectedType, patch, markDirty)}
                onSaved={handleSaved}
                onStartBreastTimer={startBreastTimer}
                onSwitchBreastSide={switchBreastSide}
                onStartSleepTimer={startSleepTimer}
                onCancelSleepTimer={cancelSleepTimer}
                onFinishTimer={finishTimer}
                sleepTimerBusy={sleepTimerBusy}
                sleepTimerError={sleepTimerError}
              />
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-5 sm:px-6 sm:pb-6">
                <div className="mx-auto max-w-2xl">
                  <div className="space-y-5">
                    {visibleRecordTypeGroups.map(group => (
                      <section key={group.label} aria-labelledby={`record-group-${group.label}`}>
                        <h3 id={`record-group-${group.label}`} className="mb-2 text-sm font-semibold text-foreground">{group.label}</h3>
                        <div className="grid grid-cols-4 gap-x-2 gap-y-3 sm:grid-cols-5">
                          {group.types.map(item => {
                            const tone = toneClasses[item.tone]
                            const Icon = item.icon
                            return (
                              <button key={item.type} type="button" onClick={() => { setSelectedType(item.type); ensureDraft(item.type) }} className="group flex min-h-[76px] flex-col items-center justify-center rounded-lg px-1.5 py-2 text-center transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                                <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${tone.soft} transition-colors group-hover:ring-1 group-hover:ring-border-strong`}><Icon size={20} className={tone.icon} /></span>
                                <span className="mt-1.5 text-xs font-medium text-foreground-soft sm:text-sm">{item.label}</span>
                              </button>
                            )
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                </div>
              </div>
            )}
        </AdaptiveDialog>
      ) : null}

      {savedRecord ? (
        <div className="fixed inset-x-3 top-4 z-[100] mx-auto max-w-xl rounded-xl bg-slate-950 px-4 py-3 text-white shadow-2xl" role="status" aria-live="polite">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300"><Check size={19} /></div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">已记录：{savedRecord.summary}</p>
                {toastError ? <p className="mt-0.5 text-xs text-red-300">{toastError}</p> : <p className="mt-0.5 text-xs text-foreground-subtle">数据已经保存</p>}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:ml-auto sm:flex sm:shrink-0">
              {!savedRecord.isUpdate ? (
                <button type="button" disabled={undoing} onClick={() => void handleUndo()} className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-white px-3 text-sm font-semibold text-foreground shadow-sm hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--background)] disabled:cursor-wait disabled:opacity-70">
                  <RotateCcw size={15} />
                  {undoing ? '撤销中' : '撤销记录'}
                </button>
              ) : null}
              <button type="button" onClick={() => openComposer()} className="flex min-h-10 items-center justify-center gap-1 rounded-lg border border-white/20 bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">继续记录<ChevronRight size={15} /></button>
            </div>
          </div>
        </div>
      ) : null}
    </RecordComposerContext.Provider>
  )
}
