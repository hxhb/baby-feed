'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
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
import { PageBabyContext, missingMembers, pageDenial, type MembershipSnapshot } from '@/components/PageBabyContext'
import {
  canWrite,
  clearSavedTimer,
  draftKey,
  editDraft,
  mergeDraft,
  notifyAccessFailure,
  resolveTarget,
  syncSleepTimer,
  withoutBaby,
  type Drafts,
} from '@/components/record-composer/composer-context'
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
    || !Number.isFinite(new Date(parsed.startedAt).getTime())
  ) return null
  if (parsed.kind === 'breast') {
    if (
      (parsed.side !== 'left' && parsed.side !== 'right')
      || typeof parsed.leftSeconds !== 'number'
      || typeof parsed.rightSeconds !== 'number'
      || parsed.leftSeconds < 0 || parsed.rightSeconds < 0
      || !Number.isFinite(new Date(parsed.startedAt - (parsed.leftSeconds + parsed.rightSeconds) * 1000).getTime())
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
  const [pageBaby, setPageBaby] = useState<{ babyId: string } | null>(null)
  const account = useMemo(() => ({
    userId,
    active: true,
    writable: new Set<string>(),
    snapshot: { members: null, revoked: new Set<string>(), sessionExpired: false } as MembershipSnapshot,
  }), [userId])
  const [snapshot, setSnapshot] = useState(account.snapshot)
  const publishSnapshot = useCallback((next: MembershipSnapshot) => {
    account.snapshot = next
    setSnapshot(next)
  }, [account])
  const babies = useMemo(() => snapshot.members ?? [], [snapshot.members])
  const needsPageBaby = pathname === '/' || pathname === '/growth' || pathname === '/stats' || pathname === '/timeline'
  const pageTarget = pageDenial(snapshot, pageBaby?.babyId) ? '' : pageBaby?.babyId ?? (needsPageBaby ? '' : undefined)
  const pageContext = useMemo(() => ({ register: setPageBaby, babyId: pageTarget, snapshot }), [pageTarget, snapshot])
  const [targetBabyId, setTargetBabyId] = useState<string | null>(null)
  const [openingPatch, setOpeningPatch] = useState<DraftPatch | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [selectedType, setSelectedType] = useState<ComposerRecordType | null>(null)
  const [defaultBabyId, setDefaultBabyId] = useState('')
  const [babiesLoading, setBabiesLoading] = useState(false)
  const [babiesError, setBabiesError] = useState('')
  const [drafts, setDrafts] = useState<Drafts>({})
  const [savedRecord, setSavedRecord] = useState<SavedRecord | null>(null)
  const [toastError, setToastError] = useState('')
  const [undoing, setUndoing] = useState(false)
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false)
  const [launcherScope, setLauncherScope] = useState<'feeding' | 'health' | null>(null)
  const [ownedActiveTimer, setOwnedActiveTimer] = useState<{ userId: string; timer: ActiveRecordTimer } | null>(null)
  const [reviewTimer, setReviewTimer] = useState<ActiveRecordTimer | null>(null)
  const [timerNow, setTimerNow] = useState(() => Date.now())
  const [sleepTimerBusy, setSleepTimerBusy] = useState(false)
  const [timerBarCollapsed, setTimerBarCollapsed] = useState(false)
  const [sleepTimerError, setSleepTimerError] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)
  const discardDialogRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const discardPreviousFocusRef = useRef<HTMLElement | null>(null)
  const routeOpenedRef = useRef(false)
  const babiesRequest = useRef<AbortController | null>(null)
  const pageBabyId = useRef<string | undefined>(undefined)
  useLayoutEffect(() => { pageBabyId.current = pageBaby?.babyId }, [pageBaby])
  const previousUserIdRef = useRef<string | null>(null)
  const persistedTimerUserIdRef = useRef<string | null>(null)
  const timer = ownedActiveTimer?.userId === userId ? ownedActiveTimer.timer : null
  const timerBaby = babies.find(baby => baby.id === timer?.babyId)
  const activeTimer = canWrite(timerBaby) ? timer : null
  const selectedBaby = babies.find(baby => baby.id === targetBabyId)
  const selectedKey = selectedType && userId && targetBabyId ? draftKey(userId, targetBabyId, selectedType) : ''
  const selectedDraft = drafts[selectedKey]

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

  useLayoutEffect(() => {
    account.active = true
    const previousUserId = previousUserIdRef.current
    if (
      (previousUserId && previousUserId !== userId)
      || (!userId && status === 'unauthenticated')
    ) clearPrivateBrowserState()
    previousUserIdRef.current = userId

    setIsOpen(false)
    setSelectedType(null)
    setTargetBabyId(null)
    setOpeningPatch(null)
    account.writable.clear()
    publishSnapshot({ members: null, revoked: account.snapshot.revoked, sessionExpired: status === 'unauthenticated' })
    setDefaultBabyId('')
    setDrafts({})
    setSavedRecord(null)
    setToastError('')
    setSleepTimerError('')
    setSleepTimerBusy(false)
    setUndoing(false)
    setBabiesLoading(false)
    setBabiesError('')
    setShowDiscardConfirm(false)
    setActiveTimer(null)
    setReviewTimer(null)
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
    return () => {
      account.active = false
      babiesRequest.current?.abort()
    }
  }, [account, publishSnapshot, setActiveTimer, status, userId])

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

  const forgetBaby = useCallback((babyId: string, readOnly = false) => {
    const { members, revoked, sessionExpired } = account.snapshot
    if (!readOnly) invalidateRecordRelatedCaches(babyId)
    account.writable.delete(babyId)
    setDrafts(current => withoutBaby(current, babyId))
    setReviewTimer(current => current?.babyId === babyId ? null : current)
    setActiveTimer(current => current?.babyId === babyId ? null : current)
    setSavedRecord(current => current?.babyId === babyId ? null : current)
    publishSnapshot({
      sessionExpired,
      revoked: readOnly ? revoked : new Set([...revoked, babyId]),
      members: members?.flatMap(baby => {
        if (baby.id !== babyId) return [baby]
        return readOnly ? [{ ...baby, role: 'VIEWER' as const }] : []
      }) ?? null,
    })
    setToastError('')
    setSleepTimerError('')
    setShowDiscardConfirm(false)
    setOpeningPatch(current => current?.babyId === babyId ? null : current)
  }, [account, publishSnapshot, setActiveTimer])

  const expireSession = useCallback(() => {
    account.active = false
    account.writable.clear()
    babiesRequest.current?.abort()
    clearPrivateBrowserState()
    publishSnapshot({ members: null, revoked: account.snapshot.revoked, sessionExpired: true })
    setDrafts({})
    setOpeningPatch(null)
    setSavedRecord(null)
    setActiveTimer(null)
    setReviewTimer(null)
    setDefaultBabyId('')
    setBabiesLoading(false)
    setBabiesError('登录已失效，请重新登录')
    setShowDiscardConfirm(false)
    setToastError('')
    setSleepTimerError('')
  }, [account, publishSnapshot, setActiveTimer])

  useLayoutEffect(() => {
    const revoke = (event: Event) => {
      const detail = (event as CustomEvent<{ babyId: string; status?: number }>).detail
      if (detail?.status === 401) expireSession()
      else if (detail?.babyId) forgetBaby(detail.babyId)
    }
    window.addEventListener('baby-feed:access-revoked', revoke)
    return () => window.removeEventListener('baby-feed:access-revoked', revoke)
  }, [expireSession, forgetBaby])

  const loadBabies = useCallback(async () => {
    if (!account.userId || !account.active) return
    babiesRequest.current?.abort()
    const controller = new AbortController()
    babiesRequest.current = controller
    const { signal } = controller
    if (account.snapshot.members === null) setBabiesLoading(true)
    setBabiesError('')
    try {
      const profileRequest = fetch('/api/user/profile', { signal, cache: 'no-store' }).catch(() => null)
      const babiesResponse = await fetch('/api/babies', { signal, cache: 'no-store' })
      if (signal.aborted) return
      if (babiesResponse.status === 401 && notifyAccessFailure(babiesResponse, pageBabyId.current ?? '')) return
      if (!babiesResponse.ok) throw new Error('宝宝信息加载失败')
      const babyList = await babiesResponse.json()
      if (signal.aborted) return
      if (!Array.isArray(babyList) || !babyList.every(baby =>
        typeof baby?.id === 'string' && baby.id && typeof baby.name === 'string' && ['OWNER', 'EDITOR', 'VIEWER'].includes(baby.role)
      )) throw new Error('宝宝信息加载失败')
      for (const id of missingMembers(account.snapshot, babyList, pageBabyId.current)) {
        notifyAccessFailure(new Response(null, { status: 404 }), id)
      }
      const normalized: BabyOption[] = babyList
        .filter((baby: BabyOption) => !account.snapshot.revoked.has(baby.id))
        .map(({ id, name, role }: BabyOption) => ({ id, name, role }))
      account.writable = new Set(normalized.filter(canWrite).map(baby => baby.id))
      publishSnapshot({ ...account.snapshot, members: normalized })
      setDrafts(current => Object.fromEntries(Object.entries(current).filter(([, draft]) =>
        canWrite(normalized.find(baby => baby.id === draft.babyId)),
      )))
      setSavedRecord(current => canWrite(normalized.find(baby => baby.id === current?.babyId)) ? current : null)
      setActiveTimer(current => canWrite(normalized.find(baby => baby.id === current?.babyId)) ? current : null)
      const profileResponse = await profileRequest
      if (signal.aborted) return
      if (profileResponse?.status === 401 && notifyAccessFailure(profileResponse, pageBabyId.current ?? '')) return
      const profile = profileResponse?.ok ? await profileResponse.json().catch(() => null) : null
      if (!signal.aborted) {
        const fallbackBabyId = normalized.find(canWrite)?.id ?? normalized[0]?.id ?? ''
        setDefaultBabyId(profile?.activeBabyId ?? fallbackBabyId)
      }
    } catch (error) {
      if (!signal.aborted) setBabiesError(error instanceof Error ? error.message : '宝宝信息加载失败')
    } finally {
      if (!signal.aborted) setBabiesLoading(false)
    }
  }, [account, publishSnapshot, setActiveTimer])

  const onWriteDenied = useCallback((babyId: string) => {
    forgetBaby(babyId, true)
    void loadBabies()
  }, [forgetBaby, loadBabies])

  useEffect(() => {
    if (status === 'authenticated') void loadBabies()
  }, [loadBabies, status, pageBaby?.babyId])

  useLayoutEffect(() => {
    const babyId = pageBaby?.babyId
    if (babyId && pageDenial(snapshot, babyId) === 'baby') invalidateRecordRelatedCaches(babyId)
  }, [pageBaby, snapshot])

  useEffect(() => {
    if (status !== 'authenticated') return
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadBabies()
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) void loadBabies()
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pageshow', restore)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pageshow', restore)
    }
  }, [loadBabies, status])

  const syncOngoingSleepFromServer = useCallback(async (targetBabyId: string, signal: AbortSignal) => {
    if (!targetBabyId || status !== 'authenticated') return
    try {
      const today = getBeijingToday()
      const response = await fetch(`/api/health?babyId=${encodeURIComponent(targetBabyId)}&type=SLEEP&date=${today}`, { signal })
      if (signal.aborted || !account.active || !account.writable.has(targetBabyId)) return
      if (notifyAccessFailure(response, targetBabyId) || !response.ok) return
      const records = await response.json()
      if (signal.aborted || !Array.isArray(records) || !account.active || !account.writable.has(targetBabyId)) return

      const active = findActiveOngoingSleep(
        records
          .filter((item: { sleepStartTime?: string | null }) => Boolean(item.sleepStartTime))
          .map((item: { id: string; sleepStartTime: string; sleepEndTime?: string | null }) => ({
            id: item.id,
            startTime: item.sleepStartTime,
            endTime: item.sleepEndTime ?? null,
          })),
      )

      setActiveTimer(current => syncSleepTimer(current, targetBabyId, active))
    } catch (error) {
      if (!signal.aborted) console.error('同步进行中睡眠失败:', error)
    }
  }, [account, setActiveTimer, status])

  const syncBabyId = activeTimer?.babyId ?? pageTarget ?? defaultBabyId
  const syncAllowed = canWrite(babies.find(baby => baby.id === syncBabyId))
  useEffect(() => {
    if (status !== 'authenticated' || !syncAllowed) return
    let controller = new AbortController()
    const handleRecordsUpdated = () => {
      controller.abort()
      controller = new AbortController()
      void syncOngoingSleepFromServer(syncBabyId, controller.signal)
    }
    handleRecordsUpdated()
    window.addEventListener('baby-feed:records-updated', handleRecordsUpdated)
    return () => {
      controller.abort()
      window.removeEventListener('baby-feed:records-updated', handleRecordsUpdated)
    }
  }, [activeTimer?.kind, babies, status, syncAllowed, syncBabyId, syncOngoingSleepFromServer])

  const ensureDraft = useCallback((type: ComposerRecordType, babyId: string, patch: DraftPatch = {}, dirty = false) => {
    if (!userId || !account.writable.has(babyId)) return
    const key = draftKey(userId, babyId, type)
    setDrafts(current => {
      const existing = current[key]
      const sameRecord = patch.editingRecordId === undefined
        ? !existing?.editingRecordId
        : patch.editingRecordId === existing?.editingRecordId
      // Reuse an existing draft only if it has unsaved user edits for the same record;
      // otherwise start fresh with current Beijing time so reopening never saves stale timestamps.
      const base = existing && existing.dirty && sameRecord ? existing : createComposerDraft(babyId, getBeijingNow())
      return {
        ...current,
        [key]: mergeDraft(base, patch, dirty),
      }
    })
  }, [account, userId])

  const openComposer = useCallback((type: ComposerRecordType | null = null, options?: OpenComposerOptions) => {
    if (!userId || !account.active) return
    const target = resolveTarget(options?.patch?.babyId, pageTarget, null)
    setReviewTimer(null)
    setSavedRecord(null)
    setToastError('')
    setSleepTimerError('')
    setShowDiscardConfirm(false)
    setLauncherScope(options?.scope ?? null)
    setTargetBabyId(target)
    setSelectedType(type)
    setOpeningPatch(type ? { ...options?.patch, babyId: target ?? undefined } : null)
    setIsOpen(true)
    void loadBabies()
  }, [account, loadBabies, pageTarget, userId])

  useLayoutEffect(() => {
    if (!isOpen || babiesLoading || babiesError) return
    const babyId = targetBabyId ?? defaultBabyId
    if (targetBabyId === null) setTargetBabyId(babyId)
    if (openingPatch && selectedType && canWrite(selectedBaby)) {
      ensureDraft(selectedType, babyId, openingPatch)
      setOpeningPatch(null)
    }
  }, [babiesError, babiesLoading, defaultBabyId, ensureDraft, isOpen, openingPatch, selectedBaby, selectedType, targetBabyId])

  useEffect(() => {
    if (status !== 'authenticated' || pathname !== '/add') {
      routeOpenedRef.current = false
      return
    }
    if (routeOpenedRef.current) return
    routeOpenedRef.current = true
    const queryType = getComposerTypeFromQuery(new URLSearchParams(window.location.search).get('type'))
    const babyId = new URLSearchParams(window.location.search).get('babyId')
    openComposer(queryType, babyId === null ? undefined : { patch: { babyId } })
  }, [openComposer, pathname, status])

  const closeImmediately = useCallback(() => {
    if (selectedKey && !selectedDraft?.dirty) {
      setDrafts(current => {
        if (!(selectedKey in current)) return current
        const next = { ...current }
        delete next[selectedKey]
        return next
      })
    }
    setIsOpen(false)
    setSelectedType(null)
    setReviewTimer(null)
    setOpeningPatch(null)
    setShowDiscardConfirm(false)
    window.setTimeout(() => previousFocusRef.current?.focus(), 0)
    if (pathname === '/add') router.replace('/')
  }, [pathname, router, selectedDraft?.dirty, selectedKey])

  const openBabySettings = useCallback(() => {
    setIsOpen(false)
    setSelectedType(null)
    setShowDiscardConfirm(false)
    window.setTimeout(() => previousFocusRef.current?.focus(), 0)
    if (pathname === '/add') router.replace('/settings')
    else router.push('/settings')
  }, [pathname, router])

  const closeComposer = useCallback(() => {
    if (selectedDraft?.dirty) {
      discardPreviousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setShowDiscardConfirm(true)
      return
    }
    closeImmediately()
  }, [closeImmediately, selectedDraft])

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

  const selectBaby = (babyId: string) => {
    if (!selectedType || !canWrite(babies.find(baby => baby.id === babyId))) return
    if (selectedDraft?.dirty || selectedDraft?.editingRecordId || sleepTimerBusy) return
    if (activeTimer?.babyId === targetBabyId && (
      (selectedType === 'BREAST_MILK' && activeTimer.kind === 'breast') ||
      (selectedType === 'SLEEP' && activeTimer.kind === 'sleep')
    )) return
    setTargetBabyId(babyId)
    ensureDraft(selectedType, babyId)
  }

  const clearDraft = useCallback(() => {
    setDrafts(current => {
      const next = { ...current }
      delete next[selectedKey]
      return next
    })
  }, [selectedKey])

  const handleSaved = useCallback((record: SavedRecord) => {
    if (!selectedType || !account.active || !account.writable.has(record.babyId)) return
    if (selectedType === 'SLEEP' || selectedType === 'BREAST_MILK') {
      setActiveTimer(current => clearSavedTimer(current, reviewTimer, record.babyId, record.id))
    }
    setReviewTimer(null)
    clearDraft()
    setSavedRecord(record)
    setToastError('')
    setSleepTimerError('')
    closeImmediately()
    window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
    router.refresh()
  }, [account, clearDraft, closeImmediately, reviewTimer, router, selectedType, setActiveTimer])

  const startBreastTimer = useCallback((side: 'left' | 'right', babyId: string) => {
    if (!account.writable.has(babyId) || sleepTimerBusy) return
    const prompt = activeTimer?.kind === 'sleep' && activeTimer.recordId
      ? '当前有一项睡眠计时正在后台记录（切换后入睡记录仍保留为进行中）。要开始亲喂计时吗？'
      : '当前有一项计时正在进行。要结束它并开始新的亲喂计时吗？'
    if (activeTimer && !window.confirm(prompt)) return
    setActiveTimer({ kind: 'breast', babyId, side, startedAt: Date.now(), leftSeconds: 0, rightSeconds: 0 })
  }, [account, activeTimer, setActiveTimer, sleepTimerBusy])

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
    if (!account.writable.has(babyId) || sleepTimerBusy) return
    const prompt = activeTimer?.kind === 'sleep' && activeTimer.recordId
      ? '当前已有进行中的入睡记录（不会自动结束原记录）。要新建一条睡眠计时吗？'
      : '当前有一项计时正在进行。要结束它并开始睡眠计时吗？'
    if (activeTimer && !window.confirm(prompt)) return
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
      if (!account.active || !account.writable.has(babyId) || notifyAccessFailure(response, babyId, onWriteDenied)) return
      const created = await response.json().catch(() => null)
      if (!account.active || !account.writable.has(babyId)) return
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
      if (account.active && account.writable.has(babyId)) setSleepTimerError(error instanceof Error ? error.message : '开始睡眠失败，请重试')
    } finally {
      if (account.active) setSleepTimerBusy(false)
    }
  }, [account, activeTimer, onWriteDenied, router, setActiveTimer, sleepTimerBusy])

  const cancelSleepTimer = useCallback(async () => {
    if (!activeTimer || activeTimer.kind !== 'sleep' || sleepTimerBusy) return
    if (!window.confirm('确定取消本次入睡记录？未结束的入睡记录将被删除。')) return
    setSleepTimerBusy(true)
    setSleepTimerError('')
    try {
      if (activeTimer.recordId) {
        const response = await fetch(
          `/api/health/${activeTimer.recordId}?babyId=${encodeURIComponent(activeTimer.babyId)}&expectedOngoingStart=${encodeURIComponent(new Date(activeTimer.startedAt).toISOString())}`,
          { method: 'DELETE' },
        )
        if (!account.active || !account.writable.has(activeTimer.babyId)) return
        if (response.status === 409 || response.status === 404) {
          invalidateRecordRelatedCaches(activeTimer.babyId)
          window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
          throw new Error('睡眠已变更，未删除记录，请核对时间轴。')
        }
        if (notifyAccessFailure(response, activeTimer.babyId, onWriteDenied)) return
        if (!response.ok) {
          const result = await response.json().catch(() => null)
          throw new Error(result?.error || '取消失败，请重试')
        }
        invalidateRecordRelatedCaches(activeTimer.babyId)
        window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      }
      setActiveTimer(current => current === activeTimer ? null : current)
      window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      router.refresh()
    } catch (error) {
      if (account.active && account.writable.has(activeTimer.babyId)) setSleepTimerError(error instanceof Error ? error.message : '取消失败，请重试')
    } finally {
      if (account.active) setSleepTimerBusy(false)
    }
  }, [account, activeTimer, onWriteDenied, router, setActiveTimer, sleepTimerBusy])

  const openFinishSleep = useCallback(({ recordId, babyId, startTime }: FinishSleepOptions) => {
    const nowLocal = getBeijingNow()
    openComposer('SLEEP', { patch: {
      babyId,
      editingRecordId: recordId,
      eventTime: nowLocal,
      sleepStartTime: toBeijingDatetimeLocal(startTime),
      sleepEndTime: nowLocal,
    } })
  }, [openComposer])

  const finishTimer = useCallback(() => {
    if (!activeTimer || sleepTimerBusy || !account.writable.has(activeTimer.babyId)) return
    const babyId = activeTimer.babyId
    setReviewTimer(activeTimer)
    setTargetBabyId(babyId)
    setLauncherScope(null)
    setOpeningPatch(null)
    setShowDiscardConfirm(false)
    setSavedRecord(null)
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
      ensureDraft('BREAST_MILK', babyId, patch, true)
      // 保留亲喂计时到真正保存后再清除，避免误点「完成」后无法继续
      setIsOpen(true)
    } else {
      const nowLocal = getBeijingNow()
      setSelectedType('SLEEP')
      ensureDraft('SLEEP', babyId, {
        editingRecordId: activeTimer.recordId ?? null,
        eventTime: nowLocal,
        sleepStartTime: toBeijingDatetimeLocal(new Date(activeTimer.startedAt).toISOString()),
        sleepEndTime: nowLocal,
      })
      setIsOpen(true)
    }
  }, [account, activeTimer, ensureDraft, sleepTimerBusy])

  const handleUndo = async () => {
    if (!savedRecord?.canUndo || undoing || !account.writable.has(savedRecord.babyId)) return
    setUndoing(true)
    setToastError('')
    try {
      const babyId = encodeURIComponent(savedRecord.babyId)
      const response = savedRecord.kind === 'milestones'
        ? await fetch(`/api/milestones?babyId=${babyId}`, {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'remove', id: savedRecord.id }),
        })
        : await fetch(`/api/${savedRecord.kind}/${savedRecord.id}?babyId=${babyId}`, { method: 'DELETE' })
      if (!account.active || !account.writable.has(savedRecord.babyId) || notifyAccessFailure(response, savedRecord.babyId, onWriteDenied)) return
      if (!response.ok) {
        const result = await response.json().catch(() => null)
        throw new Error(result?.error || '撤销失败，请到时间轴中删除')
      }
      invalidateRecordRelatedCaches(savedRecord.babyId)
      window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      setSavedRecord(current => current === savedRecord ? null : current)
      window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      router.refresh()
    } catch (error) {
      if (account.active && account.writable.has(savedRecord.babyId)) setToastError(error instanceof Error ? error.message : '撤销失败，请到时间轴中删除')
    } finally {
      if (account.active) setUndoing(false)
    }
  }

  const selectedMeta = selectedType ? getRecordTypeMeta(selectedType) : null
  const selectedTone = selectedMeta ? toneClasses[selectedMeta.tone] : null
  const SelectedTypeIcon = selectedMeta?.icon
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

  const timerTitle = `${timerBaby?.name ?? '宝宝'} · ` + (activeTimer?.kind === 'breast'
    ? '亲喂 · ' + (activeTimer.side === 'left' ? '左侧' : '右侧')
    : '宝宝正在睡')
  const timerElapsedSeconds = activeTimer
    ? (() => {
        const live = Math.max(0, Math.floor((timerNow - activeTimer.startedAt) / 1000))
        if (activeTimer.kind === 'breast') {
          return live + (activeTimer.side === 'left' ? activeTimer.leftSeconds : activeTimer.rightSeconds)
        }
        return live
      })()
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
      <PageBabyContext.Provider value={pageContext}>{children}</PageBabyContext.Provider>

      {activeTimer ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(6.5rem+env(safe-area-inset-bottom,0px))] z-[45] flex justify-end px-3 md:bottom-5 md:px-6">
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
                  onClick={() => openComposer(activeTimer.kind === 'breast' ? 'BREAST_MILK' : 'SLEEP', { patch: { babyId: activeTimer.babyId } })}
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
                  disabled={sleepTimerBusy}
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
                    clearDraft()
                    closeImmediately()
                  }} className="min-h-11 rounded-lg bg-red-600 text-sm font-semibold text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">放弃并关闭</button>
                </div>
              </div>
            </div>
          ) : null}
        >
            <header className="flex min-h-16 items-center gap-2 border-b border-border-strong px-3 sm:px-5">
              {selectedType ? (
                <button type="button" onClick={() => {
                  if (selectedKey && !selectedDraft?.dirty) clearDraft()
                  setReviewTimer(null)
                  setOpeningPatch(null)
                  setSelectedType(null)
                  setLauncherScope(null)
                }} aria-label="返回记录类型" data-autofocus className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground-soft hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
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
                  <p className="truncate text-sm text-foreground-soft">{selectedBaby?.name ?? '宝宝'} · {launcherScope ? '选择要添加的项目' : '刚刚发生了什么？'}</p>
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
            ) : babies.length === 0 && !targetBabyId ? (
              <div className="flex min-h-80 flex-1 flex-col items-center justify-center px-6 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Plus size={22} /></div>
                <p className="mt-4 font-semibold text-foreground">先添加宝宝信息</p>
                <p className="mt-1 text-sm text-foreground-soft">有宝宝资料后才能创建记录。</p>
                <button type="button" onClick={openBabySettings} className="mt-5 min-h-11 rounded-button gradient-primary px-4 text-sm font-semibold text-white shadow-elevated hover:opacity-95">前往设置</button>
              </div>
            ) : !canWrite(selectedBaby) ? (
              <div role="status" className="flex min-h-80 flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-foreground-soft">
                <p>{selectedBaby?.role === 'VIEWER' ? '当前宝宝仅可查看，无法添加记录。' : '当前宝宝不可用，请检查访问权限或重新选择宝宝。'}</p>
                {!pageBaby?.babyId && babies.some(canWrite) ? (
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    {babies.filter(canWrite).map(baby => (
                      <button
                        key={baby.id}
                        type="button"
                        onClick={() => {
                          setOpeningPatch(null)
                          setSelectedType(null)
                          setTargetBabyId(baby.id)
                        }}
                        className="min-h-10 rounded-full border border-brand-200 bg-brand-50 px-3.5 text-sm font-medium text-brand-700 transition-colors hover:bg-brand-100"
                      >
                        切换到 {baby.name}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : selectedType && selectedDraft ? (
              <RecordComposerEditor
                key={`${selectedKey}:${selectedDraft.editingRecordId ?? ''}`}
                type={selectedType}
                babies={babies}
                draft={selectedDraft}
                timer={activeTimer}
                reviewingTimer={Boolean(reviewTimer && reviewTimer === activeTimer)}
                timerNow={timerNow}
                onSelectBaby={selectBaby}
                onWriteDenied={onWriteDenied}
                onChange={(patch, markDirty = true) => setDrafts(current => editDraft(current, selectedKey, patch, markDirty))}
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
                              <button key={item.type} type="button" onClick={() => { setSelectedType(item.type); ensureDraft(item.type, targetBabyId!) }} className="group flex min-h-[76px] flex-col items-center justify-center rounded-lg px-1.5 py-2 text-center transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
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
              {savedRecord.canUndo ? (
                <button type="button" disabled={undoing} onClick={() => void handleUndo()} className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-white px-3 text-sm font-semibold text-foreground shadow-sm hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--background)] disabled:cursor-wait disabled:opacity-70">
                  <RotateCcw size={15} />
                  {undoing ? '撤销中' : '撤销记录'}
                </button>
              ) : null}
              <button type="button" onClick={() => openComposer(null, { patch: { babyId: savedRecord.babyId } })} className="flex min-h-10 items-center justify-center gap-1 rounded-lg border border-white/20 bg-white/10 px-3 text-sm font-medium text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">继续记录<ChevronRight size={15} /></button>
            </div>
          </div>
        </div>
      ) : null}
    </RecordComposerContext.Provider>
  )
}
