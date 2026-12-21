'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Baby as BabyIcon, ChevronRight, PlusCircle, SlidersHorizontal } from 'lucide-react'
import { invalidateRequestCache } from '@/lib/client-request-cache'
import { getRecordIcon } from '@/lib/record-display'
import { BabyHeader } from '@/lib/ui/BabyHeader'
import { DayPanel } from '@/lib/ui/DashboardDay'
import { requestJson, webFamily } from '@/lib/web-family-client'
import type { DashboardDay } from '@/lib/dashboard'
import type { PreloadedBaby } from '@/lib/server-babies'
import { useRecordComposer } from '@/components/RecordComposerProvider'
import { getQuickRecordMeta, type RecordTypeMeta } from '@/components/record-composer/record-types'
import type { QuickRecordKey } from '@/lib/quick-records'

interface Props {
  initialBabies: PreloadedBaby[]
  initialDay: DashboardDay | null
  initialQuickRecordKeys: QuickRecordKey[]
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

export default function Dashboard({ initialBabies, initialDay, initialQuickRecordKeys }: Props) {
  const { openComposer, openFinishSleep } = useRecordComposer()
  const [babies, setBabies] = useState(initialBabies)
  const [selectedId, setSelectedId] = useState(initialDay?.babyId)
  const [preloaded, setPreloaded] = useState(initialDay)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const switching = useRef(false)
  const selected = babies.find(baby => baby.id === selectedId)

  useEffect(() => {
    setBabies(initialBabies)
    setSelectedId(initialDay?.babyId)
    setPreloaded(initialDay)
    if (initialBabies.length) return
    let active = true
    webFamily.listBabies().then(data => {
      if (!active) return
      setBabies(data)
      setSelectedId(data[0]?.id)
    }).catch(() => { if (active) setError('读取宝宝档案失败，请刷新重试') })
    return () => { active = false }
  }, [initialBabies, initialDay])

  useEffect(() => {
    const refresh = () => {
      invalidateRequestCache()
      setPreloaded(null)
      setRevision(value => value + 1)
    }
    const saved = window.sessionStorage.getItem('record_saved_ts')
    if (saved && Date.now() - Number(saved) < 10000) refresh()
    window.addEventListener('baby-feed:records-updated', refresh)
    return () => window.removeEventListener('baby-feed:records-updated', refresh)
  }, [])

  async function choose(id: string) {
    if (id === selectedId || switching.current) return
    switching.current = true
    setError('')
    try {
      await webFamily.selectBaby(id)
      setPreloaded(null)
      setSelectedId(id)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '切换宝宝失败')
    } finally {
      switching.current = false
    }
  }

  const openQuickRecord = (key: QuickRecordKey) => {
    if (key === 'GROUP_FEEDING') {
      openComposer(null, { scope: 'feeding' })
      return
    }
    if (key === 'GROUP_HEALTH') {
      openComposer(null, { scope: 'health' })
      return
    }
    openComposer(key === 'GROUP_MEMO' ? 'MEMO' : key, { patch: { babyId: selectedId || '' } })
  }

  if (error && !selected) return <div role="alert" className="bf-error">{error}</div>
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
  if (!selected) return null
  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-3.5 space-y-3.5">
      {error && <div role="alert" className="bf-error">{error}</div>}
      <DayPanel key={selected.id + ':' + revision} babyId={selected.id} initial={preloaded} request={requestJson}
        header={<BabyHeader babies={babies} current={selected} choose={choose} />}
        recordsLink={<Link className="text-xs font-semibold text-brand-600 hover:text-brand-500 flex items-center" href={`/timeline?babyId=${selected.id}`}>时间轴 <ChevronRight size={15} /></Link>}
        memoLink={<Link className="text-[11px] font-medium text-brand-600 hover:text-brand-500 transition" href="/stats?tab=memos">查看全部</Link>}
        recordIcon={type => getRecordIcon(type)}
        onWake={selected.role === 'VIEWER' ? undefined : sleep => openFinishSleep({
          recordId: sleep.id, babyId: selected.id, startTime: sleep.startTime,
        })}>
        {selected.role !== 'VIEWER' && (
          <div className="bg-white rounded-card p-3.5 shadow-card border border-orange-100/80">
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-sm font-bold text-foreground">快捷记录</h3>
              <Link
                href="/settings"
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
          </div>
        )}
      </DayPanel>
    </div>
  )
}
