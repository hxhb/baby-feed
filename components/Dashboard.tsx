'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Baby as BabyIcon, ChevronRight, PlusCircle, SlidersHorizontal } from 'lucide-react'
import { invalidateRequestCache } from '@/lib/client-request-cache'
import { getRecordIcon } from '@/lib/record-display'
import { BabyHeader } from '@/lib/ui/BabyHeader'
import { DayPanel } from '@/lib/ui/DashboardDay'
import { webFamily } from '@/lib/web-family-client'
import { babyNavigationHref, statsHref } from '@/lib/stats-navigation'
import { canWrite, recordRequest } from './record-composer/composer-context'
import GrowthSummary from './GrowthSummary'
import BabyAccessBoundary from './BabyAccessBoundary'
import type { DashboardDay } from '@/lib/dashboard'
import type { PreloadedBaby } from '@/lib/server-babies'
import { useRecordComposer } from '@/components/RecordComposerProvider'
import { QuickRecordPanel } from '@/lib/ui/QuickRecords'
import type { QuickRecordKey } from '@/lib/quick-records'

interface Props {
  initialBabies: PreloadedBaby[]
  initialDay: DashboardDay | null
  initialQuickRecordKeys: QuickRecordKey[]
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
  const request = useMemo(() => recordRequest(selectedId ?? ''), [selectedId])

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
    let lastRefresh = Date.now()
    const refresh = () => {
      lastRefresh = Date.now()
      invalidateRequestCache()
      setPreloaded(null)
      setRevision(value => value + 1)
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRefresh >= 15_000) refresh()
    }
    const saved = window.sessionStorage.getItem('record_saved_ts')
    if (saved && Date.now() - Number(saved) < 10000) refresh()
    window.addEventListener('baby-feed:records-updated', refresh)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('baby-feed:records-updated', refresh)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  async function choose(id: string) {
    if (id === selectedId || switching.current) return
    switching.current = true
    setError('')
    try {
      await webFamily.selectBaby(id)
      window.history.replaceState(null, '', babyNavigationHref('/', id))
      setPreloaded(null)
      setSelectedId(id)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '切换宝宝失败')
    } finally {
      switching.current = false
    }
  }

  const openQuickRecord = (key: QuickRecordKey) => {
    if (!selectedId) return
    const patch = { babyId: selectedId }
    if (key === 'GROUP_FEEDING') {
      openComposer(null, { scope: 'feeding', patch })
      return
    }
    if (key === 'GROUP_HEALTH') {
      openComposer(null, { scope: 'health', patch })
      return
    }
    openComposer(key === 'GROUP_MEMO' ? 'MEMO' : key, { patch })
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
  const writable = canWrite(selected)
  return (
    <BabyAccessBoundary key={selected.id} babyId={selected.id}>
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-3.5 space-y-3.5">
      {error && <div role="alert" className="bf-error">{error}</div>}
      <DayPanel key={revision} babyId={selected.id} initial={preloaded} request={request}
        header={<BabyHeader babies={babies} current={selected} choose={choose} />}
        recordsLink={<Link className="text-xs font-semibold text-brand-600 hover:text-brand-500 flex items-center" href={babyNavigationHref('/timeline', selected.id)}>时间轴 <ChevronRight size={15} /></Link>}
        memoLink={<Link className="text-[11px] font-medium text-brand-600 hover:text-brand-500 transition" href={statsHref('memos', selected.id)}>查看全部</Link>}
        recordIcon={type => getRecordIcon(type)}
        onWake={!writable ? undefined : sleep => openFinishSleep({
          recordId: sleep.id, babyId: selected.id, startTime: sleep.startTime,
        })}>
        {writable && (
          <QuickRecordPanel keys={initialQuickRecordKeys} onSelect={openQuickRecord}
            customize={<Link href="/settings" className="inline-flex items-center gap-1 text-xs font-medium text-stone-400 hover:text-brand-600 transition">
              <SlidersHorizontal size={12} />自定义
            </Link>} />
        )}
      </DayPanel>
      {selected.growthEnabled !== false && <GrowthSummary babyId={selected.id} />}
    </div>
    </BabyAccessBoundary>
  )
}
