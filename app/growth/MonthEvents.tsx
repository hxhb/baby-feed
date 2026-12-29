'use client'

import { ChevronRight, HeartPulse, Syringe } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ItemDrawerTarget, TimelineMonth } from '@/lib/growth-timeline'
import { summarizeMonthEvents, vaccineStatus, visitStatus } from '@/lib/growth-event-summary'

const shortDate = (date: string) => date.slice(5).replace('-', '/')

const tones: Record<string, string> = {
  done: 'bg-sage-50 text-sage-800',
  pending: 'bg-surface-sunken text-foreground-soft',
  attention: 'bg-orange-50 text-amber-800',
  milestone: 'bg-plum-50 text-plum-800',
}

export function Chip({ children, tone = 'pending' }: { children: ReactNode; tone?: string }) {
  return <span className={`inline-flex max-w-full items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium leading-4 ${tones[tone]}`}>{children}</span>
}

type EventRow = { key: string; title: string; status: { label: string; tone: string }; target: ItemDrawerTarget }

export function monthEventRows(node: TimelineMonth, today: string): EventRow[] {
  const rows: EventRow[] = [
    ...node.vaccines.map(entry => ({ key: entry.target.itemKey, title: entry.target.title, status: vaccineStatus(entry, today),
      target: { kind: 'vaccine' as const, id: entry.target.itemKey, month: node.month } })),
    ...node.memos.map(entry => ({ key: `memo-${entry.id}`, title: entry.title,
      status: { label: entry.completed ? '待办已处理' : entry.date < today ? '日期已过 · 核对' : `家庭安排 ${shortDate(entry.date)}`, tone: entry.date < today && !entry.completed ? 'attention' : 'pending' },
      target: { kind: 'memo' as const, id: entry.id, month: node.month } })),
    ...node.records.filter(record => record.issue || !node.vaccines.some(entry => entry.target.fact?.id === record.id)).map(entry => ({
      key: `record-${entry.id}`, title: `${entry.vaccineName || '接种记录'} · 第 ${entry.vaccineDoseNumber ?? '?'} 剂`,
      status: { label: entry.issue ? '待核实 !' : '已接种 ✓', tone: entry.issue ? 'attention' : 'done' },
      target: { kind: 'record' as const, id: entry.id, month: node.month },
    })),
    ...node.checkups.map(entry => ({ key: entry.visitKey, title: entry.title, status: visitStatus(entry, today),
      target: { kind: 'checkup' as const, id: entry.visitKey, month: node.month } })),
  ]
  if (node.bloodReminder) {
    const result = node.bloodReminder.items.find(item => item.itemKey === 'blood:6-8')?.result
    rows.push({ key: 'blood:6-8', title: '6–8 月龄血常规或血红蛋白', status: { label: result?.pending ? '结果待出' : '待核对', tone: 'attention' },
      target: { kind: 'checkup', id: node.bloodReminder.visitKey, month: node.month } })
  }
  return rows
}

export function MonthEvents({ node, today, open, compact = false }: {
  node: TimelineMonth; today: string; open: (target: ItemDrawerTarget) => void; compact?: boolean
}) {
  const rows = monthEventRows(node, today)
  if (!rows.length) return <p className="py-1 text-xs text-foreground-muted">{node.checkupsKnown ? '暂无本月接种或儿保安排。' : '暂无已读取的本月接种安排；儿保资料暂未读取。'}</p>
  return <div>
    {rows.map(({ key, title, status, target }) => {
      const Icon = target.kind === 'checkup' ? HeartPulse : Syringe
      return <button type="button" key={key} onClick={() => open(target)} className={`flex w-full items-center gap-2 border-b border-border-soft py-1.5 text-left last:border-0 ${compact ? 'min-h-10' : 'min-h-11'}`}>
        <Icon size={compact ? 14 : 17} className="shrink-0 text-sage-600" />
        <span className={`min-w-0 flex-1 break-words font-medium ${compact ? 'text-xs' : 'text-sm'}`}>{title}</span>
        <span className="max-w-[44%] shrink-0"><Chip tone={status.tone}>{status.label}</Chip></span>
        <ChevronRight size={14} className="shrink-0 text-foreground-muted" />
      </button>
    })}
    {!node.checkupsKnown && <p className="py-2 text-xs text-foreground-muted">儿保资料暂未读取，不能判断实际到访情况。</p>}
  </div>
}

export function MonthEventChips({ node, today, current }: { node: TimelineMonth; today: string; current: number }) {
  const summary = summarizeMonthEvents(node, today, current)
  return <div className="space-y-1 text-[11px] leading-5">
    {summary.attention.length > 0 && <p className="font-medium text-amber-800">{summary.attention.join(' · ')}</p>}
    {summary.recorded.length > 0 && <p className="font-medium text-sage-700">{summary.recorded.join(' · ')}</p>}
    {summary.reference.length > 0 && <p className="text-foreground-muted">{summary.reference.join(' · ')}</p>}
  </div>
}
