'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getBeijingNow, toBeijingISO } from '@/lib/time'
import { invalidateRecordRelatedCaches } from '@/lib/cache-helpers'
import RecordActionBar from '@/components/RecordActionBar'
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

const MEMO_DRAFT_STORAGE_KEY = 'baby-feed:add-record-memo-draft'

interface MemoDraft {
  title: string
  content: string
  scheduledAt: string
}

export default function MemoForm({
  initialBabies = [],
  initialSharedDraft,
  onSharedDraftChange,
  onRecordSaved,
  activeTab,
  onTabChange
}: Props) {
  const router = useRouter()
  const [babies, setBabies] = useState<BabyInfo[]>(initialBabies)
  const [loading, setLoading] = useState(false)
  const [submitError, setSubmitError] = useState('')

  const [babyId, setBabyId] = useState('')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [scheduledAt, setScheduledAt] = useState(getBeijingNow())
  const hasHydratedSharedDraft = useRef(false)
  const hasHydratedLocalDraft = useRef(false)

  useEffect(() => {
    if (initialBabies.length > 0) {
      setBabies(initialBabies)
      setBabyId(currentBabyId => currentBabyId || initialSharedDraft?.babyId || initialBabies[0].id)
      return
    }

    fetchBabies()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBabies, initialSharedDraft?.babyId])

  useEffect(() => {
    if (!initialSharedDraft || hasHydratedSharedDraft.current) {
      return
    }

    const hasSharedDraft = Boolean(initialSharedDraft.babyId || initialSharedDraft.eventTime)
    if (!hasSharedDraft) {
      return
    }

    hasHydratedSharedDraft.current = true
    setBabyId(currentBabyId => currentBabyId || initialSharedDraft.babyId)
    if (initialSharedDraft.eventTime) {
      setScheduledAt(currentScheduledAt => currentScheduledAt || initialSharedDraft.eventTime)
    }
  }, [initialSharedDraft])

  useEffect(() => {
    onSharedDraftChange?.({
      babyId,
      eventTime: scheduledAt,
      notes: ''
    })
  }, [babyId, scheduledAt, onSharedDraftChange])

  // Hydrate local draft
  useEffect(() => {
    if (hasHydratedLocalDraft.current) return
    hasHydratedLocalDraft.current = true

    try {
      const rawDraft = window.sessionStorage.getItem(MEMO_DRAFT_STORAGE_KEY)
      if (!rawDraft) return

      const parsedDraft = JSON.parse(rawDraft) as Partial<MemoDraft>
      if (typeof parsedDraft.title === 'string') setTitle(parsedDraft.title)
      if (typeof parsedDraft.content === 'string') setContent(parsedDraft.content)
      if (typeof parsedDraft.scheduledAt === 'string' && parsedDraft.scheduledAt) {
        setScheduledAt(parsedDraft.scheduledAt)
      }
    } catch (error) {
      console.error('读取备忘草稿失败:', error)
    }
  }, [])

  // Persist local draft
  useEffect(() => {
    try {
      const nextDraft: MemoDraft = { title, content, scheduledAt }
      const isEmpty = !nextDraft.title && !nextDraft.content

      if (isEmpty) {
        window.sessionStorage.removeItem(MEMO_DRAFT_STORAGE_KEY)
        return
      }

      window.sessionStorage.setItem(MEMO_DRAFT_STORAGE_KEY, JSON.stringify(nextDraft))
    } catch (error) {
      console.error('保存备忘草稿失败:', error)
    }
  }, [title, content, scheduledAt])

  // Clear error on field change
  useEffect(() => {
    if (!submitError) return
    setSubmitError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [babyId, title, content, scheduledAt])

  const fetchBabies = async () => {
    try {
      const response = await fetch('/api/babies')
      if (response.ok) {
        const data = await response.json()
        if (Array.isArray(data)) {
          setBabies(data)
          if (data.length > 0) {
            setBabyId(currentBabyId => currentBabyId || initialSharedDraft?.babyId || data[0].id)
          }
        }
      }
    } catch (error) {
      console.error('获取婴儿列表失败:', error)
    }
  }

  const getValidationMessage = useCallback(() => {
    if (!babyId) return '请先选择宝宝'
    if (!title.trim()) return '请输入备忘标题'
    return ''
  }, [babyId, title])

  const validationMessage = getValidationMessage()
  const canSubmit = babies.length > 0 && !loading && !validationMessage

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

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
      window.sessionStorage.removeItem(MEMO_DRAFT_STORAGE_KEY)
      window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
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
      <div className="rounded-2xl border border-border-soft bg-white p-3.5 shadow-sm sm:p-4">
        <label className="mb-1.5 block text-sm font-medium text-foreground-soft">
          记录类型
        </label>
        <RecordTabBar activeTab={activeTab} onTabChange={onTabChange} />
      </div>

      {/* Memo form fields */}
      <div className="rounded-2xl border border-border-soft bg-white p-3.5 shadow-sm sm:p-4">
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-clay-50">
            <CalendarCheck size={18} className="text-clay-500" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground sm:text-base">编辑备忘</h3>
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
      </div>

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
