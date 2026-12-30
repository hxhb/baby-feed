'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getBeijingNow, toBeijingISO } from '@/lib/time'
import { invalidateRecordRelatedCaches } from '@/lib/cache-helpers'
import RecordActionBar from '@/components/RecordActionBar'
import { readMemoDraft, storeMemoDraft } from './MemoDraft'
import RecordTabBar, { type ActiveTab } from '@/components/RecordTabBar'
import {
  CalendarCheck
} from 'lucide-react'

interface BabyInfo {
  id: string
  name: string
}

interface SharedDraft {
  babyId: string
  eventTime: string
  notes: string
}

interface Props {
  initialBabies?: BabyInfo[]
  initialSharedDraft?: SharedDraft
  onSharedDraftChange?: (draft: SharedDraft) => void
  onRecordSaved?: () => void
  activeTab: ActiveTab
  onTabChange: (tab: ActiveTab) => void
}

export default function MemoForm(props: Props) {
  const [loaded, setLoaded] = useState<BabyInfo[]>()
  const babies = props.initialBabies?.length ? props.initialBabies : loaded
  useEffect(() => {
    if (babies) return
    const controller = new AbortController()
    fetch('/api/babies', { signal: controller.signal })
      .then(response => response.ok ? response.json() : [])
      .then(data => {
        if (!controller.signal.aborted) setLoaded(Array.isArray(data) ? data : [])
      })
      .catch(() => { if (!controller.signal.aborted) setLoaded([]) })
    return () => controller.abort()
  }, [babies])

  const requested = props.initialSharedDraft?.babyId
  const baby = requested ? babies?.find(entry => entry.id === requested) : babies?.[0]
  return <BabyMemoForm key={baby?.id ?? ''} {...props} baby={baby} />
}

function BabyMemoForm({
  baby,
  initialSharedDraft,
  onSharedDraftChange,
  onRecordSaved,
  activeTab,
  onTabChange
}: Props & { baby?: BabyInfo }) {
  const router = useRouter()
  const babyId = baby?.id ?? ''
  const [loading, setLoading] = useState(false)
  const [submitError, setSubmitError] = useState('')

  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [scheduledAt, setScheduledAt] = useState(() => initialSharedDraft?.eventTime || getBeijingNow())
  const [hydrated, setHydrated] = useState(false)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!hydrated || !babyId) return
    onSharedDraftChange?.({
      babyId,
      eventTime: scheduledAt,
      notes: ''
    })
  }, [hydrated, babyId, scheduledAt, onSharedDraftChange])

  // Hydrate local draft
  useEffect(() => {
    if (!babyId) return
    try {
      const parsedDraft = readMemoDraft(window.sessionStorage, babyId)
      if (!parsedDraft) return
      if (typeof parsedDraft.title === 'string') setTitle(parsedDraft.title)
      if (typeof parsedDraft.content === 'string') setContent(parsedDraft.content)
      if (typeof parsedDraft.scheduledAt === 'string' && parsedDraft.scheduledAt) {
        setScheduledAt(parsedDraft.scheduledAt)
      }
    } catch (error) {
      console.error('读取备忘草稿失败:', error)
    } finally {
      setHydrated(true)
    }
  }, [babyId])

  // Persist local draft
  useEffect(() => {
    if (!hydrated || !babyId) return
    try {
      storeMemoDraft(window.sessionStorage, babyId, title || content ? { title, content, scheduledAt } : undefined)
    } catch (error) {
      console.error('保存备忘草稿失败:', error)
    }
  }, [hydrated, babyId, title, content, scheduledAt])

  // Clear error on field change
  useEffect(() => {
    if (!submitError) return
    setSubmitError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [babyId, title, content, scheduledAt])

  const getValidationMessage = useCallback(() => {
    if (!babyId) return '请先选择宝宝'
    if (!title.trim()) return '请输入备忘标题'
    if (!scheduledAt) return '请选择备忘时间'
    return ''
  }, [babyId, title, scheduledAt])

  const validationMessage = getValidationMessage()
  const canSubmit = hydrated && !loading && !validationMessage

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (loading || !hydrated) return

    const currentValidation = getValidationMessage()
    if (currentValidation) {
      setSubmitError(currentValidation)
      return
    }

    setLoading(true)

    let saved = false
    try {
      const response = await fetch('/api/memo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          babyId,
          title: title.trim(),
          content: content.trim() || null,
          scheduledAt: toBeijingISO(scheduledAt),
        })
      })

      if (response.ok) {
        saved = true
      } else {
        const error = await response.json()
        setSubmitError(error.error || '保存失败')
      }
    } catch (error) {
      console.error('保存失败:', error)
      setSubmitError('保存失败，请重试')
    } finally {
      setLoading(false)
    }

    if (saved) {
      invalidateRecordRelatedCaches(babyId)
      if (!mounted.current) return
      try {
        storeMemoDraft(window.sessionStorage, babyId)
        window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
      } catch (error) {
        console.error('清理备忘草稿失败:', error)
      }
      onRecordSaved?.()
      try {
        router.replace('/')
        router.refresh()
      } catch {
        // navigation error doesn't affect saved result
      }
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5 pb-3 sm:space-y-4 sm:pb-0">
      {/* 一级分类：喂养 / 健康 / 备忘 */}
      <fieldset disabled={loading} className="rounded-2xl border border-border-soft bg-white p-3.5 shadow-sm sm:p-4">
        <label className="mb-1.5 block text-sm font-medium text-foreground-soft">
          记录类型
        </label>
        <RecordTabBar activeTab={activeTab} onTabChange={onTabChange} />
      </fieldset>

      {/* Memo form fields */}
      <fieldset disabled={loading || !hydrated} className="min-w-0 rounded-2xl border border-border-soft bg-white p-3.5 shadow-sm sm:p-4">
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-clay-50">
            <CalendarCheck size={18} className="text-clay-500" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground sm:text-base">编辑备忘{baby && ` · ${baby.name}`}</h3>
            <p className="text-xs text-foreground-muted sm:text-sm">记录待办事项、提醒或重要备忘信息。</p>
          </div>
        </div>

        <div className="space-y-3">
          {/* Title */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-foreground-soft">
              备忘标题 <span className="text-red-400">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：接种第二针乙肝疫苗"
              maxLength={100}
              className="w-full rounded-xl border border-border-strong bg-surface-muted px-3.5 py-2.5 text-[16px] text-foreground outline-none transition focus:border-brand-300 focus:bg-white focus:ring-2 focus:ring-brand-100"
              autoFocus
            />
          </div>

          {/* Scheduled time */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-foreground-soft">
              备忘时间 <span className="text-red-400">*</span>
            </label>
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="w-full rounded-xl border border-border-strong bg-surface-muted px-3.5 py-2.5 text-[16px] text-foreground outline-none transition focus:border-brand-300 focus:bg-white focus:ring-2 focus:ring-brand-100"
            />
          </div>

          {/* Content */}
          <div>
            <label className="mb-1.5 block text-sm font-medium text-foreground-soft">
              备忘内容 <span className="text-foreground-subtle">(可选)</span>
            </label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="详细描述..."
              maxLength={500}
              rows={3}
              className="w-full resize-none rounded-xl border border-border-strong bg-surface-muted px-3.5 py-2.5 text-[16px] text-foreground outline-none transition focus:border-brand-300 focus:bg-white focus:ring-2 focus:ring-brand-100"
            />
          </div>
        </div>
      </fieldset>

      <RecordActionBar
        mode="create"
        submitError={submitError}
        validationMessage={validationMessage}
        primaryLabel={validationMessage ? '请先补充必填信息' : '保存备忘'}
        loadingLabel="保存中..."
        loading={loading}
        disabled={!canSubmit}
      />
    </form>
  )
}
