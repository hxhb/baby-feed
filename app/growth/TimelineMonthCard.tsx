'use client'

import { BookOpen, Check, ChevronRight, HeartPulse, ShieldCheck, Sparkles, Star, Utensils } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { GuideReport } from '@/lib/guide-service'
import type { GrowthReport } from '@/lib/growth-service'
import { monthLabel, shortGrowthCue, type DrawerTarget, type MonthDetailSection, type TimelineMonth } from '@/lib/growth-timeline'
import { feedingRecordText } from '@/lib/growth-insights'
import { Chip, MonthEventChips, MonthEvents } from './MonthEvents'

function Dimension({ icon: Icon, title, text, hint, open }: { icon: LucideIcon; title: string; text: string; hint?: string; open: () => void }) {
  return <button type="button" onClick={open} className="flex w-full items-start gap-2.5 py-2 text-left">
    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-sage-50 text-sage-700"><Icon size={17} /></span>
    <span className="min-w-0 flex-1 space-y-0.5">
      <span className="block text-sm font-bold">{title}</span>
      <span className="line-clamp-2 block text-xs leading-5 text-foreground-soft">{text}</span>
      {hint && <span className="block text-[11px] font-medium leading-4 text-sage-700">{hint}</span>}
    </span>
    <ChevronRight size={16} className="mt-1 shrink-0 text-foreground-muted" />
  </button>
}

export default function TimelineMonthCard({ node, selected, current, report, guide, open, edit, profileUnknown }: {
  profileUnknown: boolean
  node: TimelineMonth; selected: boolean; current: number; report: GrowthReport; guide?: GuideReport;
  open: (target: DrawerTarget) => void; edit: boolean
}) {
  const hero = node.month === current
  const summary = node
  const { digest } = summary
  const recent = hero ? guide?.recent : undefined
  const openMonth = (section?: MonthDetailSection) => open({ kind: 'month', month: node.month, section })
  const milestone = () => open({ kind: 'milestone', month: node.month })
  const feedingHint = recent ? feedingRecordText(recent) : undefined
  const issuesHint = recent ? [
    recent.sleepText && `近 7 天${recent.sleepText}`,
    recent.hasTooth ? '已有出牙记录' : '',
  ].filter(Boolean).join(' · ') : undefined
  const cardStyle = hero ? 'border-brand-400 shadow-elevated ring-1 ring-brand-200'
    : selected ? 'border-sage-400 ring-1 ring-sage-200 shadow-card' : 'border-border-soft shadow-card'
  return <article id={`growth-month-${node.month}`} data-growth-month={node.month} className={`relative scroll-mt-[60px] rounded-card border bg-surface md:scroll-mt-[116px] ${cardStyle}`}>
    <span aria-hidden className={`absolute -left-[23px] top-6 h-3 w-3 rounded-full ring-4 ring-surface-muted ${hero ? 'bg-brand-500' : node.month < current ? 'bg-sage-500' : 'bg-border-strong'}`} />
    {hero ? <>
      <button type="button" onClick={() => openMonth()} className="flex w-full items-start justify-between gap-2 rounded-t-card bg-gradient-to-br from-sage-50 to-surface p-3.5 text-left">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-brand-50 px-2 py-1 text-[11px] font-bold text-brand-700">当前 · 满 {report.age?.months} 个月 {report.age?.days} 天</span>
            {node.starred && <Star size={14} fill="currentColor" className="text-sage-700" aria-label="已收藏" />}
            {node.read && <Check size={15} className="text-sage-700" aria-label="已读" />}
          </div>
          <h2 className="text-lg font-bold leading-tight">{summary.title}</h2>
          <span className="text-xs text-foreground-muted">{node.deferred ? '指南已暂缓 · 点此恢复' : profileUnknown || guide?.guide?.guidanceType === 'general'
            ? '通用月龄参考 · 早产情况未确认，可在成长档案补充' : '本月成长焦点 · 参考与实际记录'}</span>
        </div>
        <ChevronRight size={18} className="mt-1 shrink-0 text-sage-700" />
      </button>
      <div className="px-3.5 pt-1.5">
        {!node.guidanceAvailable && <p className="py-2 text-xs text-foreground-muted">月龄或照护资料待确认，暂不展示指导建议；仍可查看已读取的实际记录。</p>}
        {(!node.guidanceAvailable || node.deferred) && <div className="flex flex-wrap items-center gap-1 py-2">
          {node.milestones.slice(0, 3).map(entry => <Chip key={entry.id} tone="milestone">{entry.first ? '首次' : ''}{entry.title}</Chip>)}
          {!node.observationsKnown && <span className="text-xs text-foreground-muted">发育记录暂未读取</span>}
          {edit && <button type="button" onClick={milestone} className="min-h-10 rounded-lg px-2 text-xs font-semibold text-plum-700">+ 记录发育</button>}
        </div>}
        {!node.deferred && node.guidanceAvailable && <div className="divide-y divide-border-soft">
          <section>
            <Dimension icon={Sparkles} title="宝贝变化" text={digest.changes} open={() => openMonth('changes')} />
            <div className="flex flex-wrap items-center gap-1 pb-2 pl-[42px]">
              {node.milestones.slice(0, 3).map(entry => <Chip key={entry.id} tone="milestone">{entry.first ? '首次' : ''}{entry.title}</Chip>)}
              {node.milestones.length > 3 && <Chip tone="milestone">+{node.milestones.length - 3} 项</Chip>}
              {!node.observationsKnown && <span className="text-xs text-foreground-muted">发育记录暂未读取</span>}
            </div>
          </section>
          <Dimension icon={BookOpen} title="早教互动" text={digest.play} open={() => openMonth('play')} />
          <Dimension icon={Utensils} title="喂养调整" text={digest.feeding} hint={feedingHint} open={() => openMonth('feeding')} />
          <Dimension icon={ShieldCheck} title="常见问题与注意" text={digest.issues} hint={issuesHint} open={() => openMonth('issues')} />
        </div>}
        <section className="border-t border-border-soft pt-2">
          <button type="button" className="flex min-h-10 w-full items-center gap-2 text-left" onClick={() => openMonth('vaccines')}>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-sage-50 text-sage-700"><HeartPulse size={17} /></span>
            <h3 className="flex-1 text-sm font-bold">疫苗与儿保</h3><ChevronRight size={16} className="text-foreground-muted" />
          </button>
          <MonthEvents node={node} today={report.today} open={open} compact />
        </section>
        <footer className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-border-soft">
          <button type="button" className="flex min-h-11 items-center gap-1 text-xs font-semibold text-sage-700" onClick={() => openMonth()}>查看完整月龄指南 <ChevronRight size={14} /></button>
          {edit && <button type="button" className="min-h-11 text-xs font-semibold text-plum-700" onClick={milestone}>+ 记录发育</button>}
        </footer>
      </div>
    </> : <button type="button" className="flex w-full items-start gap-2.5 p-3 text-left" onClick={() => openMonth()}>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-foreground-muted">
          {monthLabel(node.month)}
          {node.starred && <Star size={12} fill="currentColor" className="text-sage-700" aria-label="已收藏" />}
          {node.read && <Check size={12} className="text-sage-700" aria-label="已读" />}
        </div>
        <h2 className="text-sm font-bold leading-snug">{summary.title}</h2>
        {node.deferred ? <p className="text-xs text-foreground-muted">指南已暂缓 · 查看详情</p> : !node.guidanceAvailable ? <p className="text-xs text-foreground-muted">照护资料待确认 · 查看记录</p> : <>
          <p className="text-xs leading-5 text-foreground-soft"><strong>变化：</strong>{shortGrowthCue(digest.changes)}</p>
          <p className="text-xs leading-5 text-foreground-soft"><strong>互动：</strong>{shortGrowthCue(digest.play)}</p>
        </>}
        <MonthEventChips node={node} today={report.today} current={current} />
      </div>
      <ChevronRight className="mt-1 shrink-0 text-foreground-muted" size={16} />
    </button>}
  </article>
}
