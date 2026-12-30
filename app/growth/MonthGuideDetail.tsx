'use client'

import { BookOpen, Check, ChevronRight, HeartPulse, ListPlus, Plus, ShieldCheck, Sparkles, Star, Utensils, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { GuideReport } from '@/lib/guide-service'
import type { GuideState, ItemDrawerTarget, TimelineMonth } from '@/lib/growth-timeline'
import { feedingRecordText, feedingObservation } from '@/lib/growth-insights'
import { MonthEvents } from './MonthEvents'
import { CheckupPreparation, SharedBloodPreparation } from './CheckupPreparation'
import { button, card, type Compose, type Save } from './growth-ui'

export function MonthGuideActions({ data, states, save }: { data?: GuideReport; states: GuideState[]; save: Save }) {
  const guide = data?.guide
  if (!guide) return null
  const state = states.find(entry => entry.guideKey === guide.guideKey)
  const preference = (field: 'starred' | 'read') => save({ guideKey: guide.guideKey, field, value: !state?.[field] }, '/api/age-guide')
  return <div className="flex flex-wrap items-center gap-2">
    <p className="min-w-0 flex-1 text-xs text-foreground-muted">{guide.corrected ? `矫正 ${guide.corrected.months} 个月 ${guide.corrected.days} 天` : guide.audience}</p>
    <button className={state?.starred ? 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-100' : button} aria-pressed={!!state?.starred} onClick={() => preference('starred')}><Star size={15} fill={state?.starred ? 'currentColor' : 'none'} />{state?.starred ? '已收藏' : '收藏'}</button>
    <button className={state?.read ? 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-sage-200 bg-sage-50 px-3.5 py-2 text-sm font-semibold text-sage-700 transition-colors hover:bg-sage-100' : button} aria-pressed={!!state?.read} onClick={() => preference('read')}><Check size={15} />{state?.read ? '已读' : '标为已读'}</button>
  </div>
}

function GuideSectionHeading({ icon: Icon, title, tone, memo, children }: {
  icon: LucideIcon; title: string; tone: string; memo?: { label: string; open: () => void }; children?: ReactNode
}) {
  return <div className="flex items-center justify-between gap-2">
    <h3 className="flex min-w-0 items-center gap-2 font-bold"><Icon size={18} className={`shrink-0 ${tone}`} />{title}</h3>
    {children}
    {memo && <button type="button" aria-label={memo.label} title={memo.label} onClick={memo.open}
      className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-muted hover:text-sage-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
      <ListPlus size={19} aria-hidden="true" />
    </button>}
  </div>
}

export default function MonthGuideDetail({ node, currentMonth, today, babyId, data, states, error, retry, drill, advance, edit, save, compose, premature }: {
  node: TimelineMonth; currentMonth: number; today: string; babyId: string; data?: GuideReport; states: GuideState[];
  error: boolean; retry: () => void; drill: (target: ItemDrawerTarget) => void; advance: () => void;
  edit: boolean; save: Save; compose: Compose; premature?: boolean
}) {
  const guide = data?.guide
  const recent = data?.recent
  const state = states.find(entry => entry.guideKey === guide?.guideKey)
  const deferred = state?.deferred
  const addMemo = (title: string, content: string) => compose('MEMO', { babyId, memoTitle: `${node.month} 月龄 · ${title}`, memoContent: content, editingRecordId: null })
  const updateDeferred = () => save({ guideKey: guide?.guideKey, field: 'deferred', value: !deferred }, '/api/age-guide')
  const reached = node.month <= currentMonth
  const showObservations = reached && node.observationsKnown
  const openMilestones = (skill?: string) => drill({ kind: 'milestone', month: node.month, skill })
  return <>
    {(!data || error) && <div className="rounded-xl bg-surface-muted p-3 text-xs text-foreground-muted">
      {error ? <button className={button} onClick={retry}>{data ? '指南更新失败，当前为上次资料' : '指南读取失败'} · 重试</button> : '正在整理完整月龄指南…'}
    </div>}
    {data && !guide && <p className="text-xs text-foreground-muted">当前暂无适用指南，请按医生建议随访。</p>}
    {guide && deferred && <div className="rounded-xl bg-surface-muted p-3">
      <p>本月指南已暂缓展示。</p>
      <button className={button} onClick={updateDeferred}>恢复指南展示</button>
    </div>}
    {((guide && !deferred) || reached) && <section id="month-detail-changes" className="min-w-0 space-y-1.5 px-1 py-1">
      <GuideSectionHeading icon={Sparkles} title="宝贝变化" tone="text-plum-600">
        {showObservations && <button type="button" onClick={() => openMilestones()}
          className="-my-2 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-plum-700 hover:bg-plum-50 focus-visible:ring-2 focus-visible:ring-brand-500">
          {edit ? <><Plus size={15} aria-hidden="true" />记录变化</> : '全部观察'}
        </button>}
      </GuideSectionHeading>
      {guide && !deferred && <p className="text-sm leading-relaxed text-foreground-soft">{guide.signs}</p>}
      {reached && !node.observationsKnown && <p className="text-xs text-foreground-muted">发育记录暂未读取</p>}
      {showObservations && node.milestones.length > 0 && <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg text-sm text-plum-700 focus-visible:ring-2 focus-visible:ring-brand-500 [&::-webkit-details-marker]:hidden">
          <span className="shrink-0 font-medium">发育瞬间 · {node.milestones.length} 条</span>
          <span className="min-w-0 flex-1 truncate text-xs text-foreground-muted group-open:invisible">{node.milestones[0].title}</span>
          <ChevronRight size={16} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-90" />
        </summary>
        <div className="divide-y divide-border-soft border-t border-border-soft">
          {node.milestones.map(entry => <button type="button" key={entry.id} onClick={() => openMilestones(entry.skill)}
            className="flex min-h-11 w-full items-center justify-between gap-2 py-2 text-left">
            <span className="min-w-0 break-words text-sm">
              <strong>{entry.first ? '首次' : ''}{entry.title}</strong> <time className="text-xs text-foreground-muted">{entry.date}</time>
              {entry.description && <span className="mt-1 block text-xs text-foreground-soft">{entry.description}</span>}
            </span>
            <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-foreground-muted" />
          </button>)}
        </div>
      </details>}
    </section>}
    {guide && !deferred && <>
      <section id="month-detail-play" className={`${card} space-y-3`}>
        <GuideSectionHeading icon={BookOpen} title="早教与亲子互动" tone="text-sage-700"
          memo={edit ? { label: '将亲子互动加入待办', open: () => addMemo('亲子互动', `${guide.play}\n${guide.stop}`) } : undefined} />
        <p>{guide.play}</p>
        <p className="rounded-xl bg-surface-muted p-3 text-xs text-foreground-soft">{guide.stop}</p>
      </section>
      <section id="month-detail-feeding" className={`${card} space-y-3`}>
        <GuideSectionHeading icon={Utensils} title="喂养与补剂调整" tone="text-sage-700"
          memo={edit ? { label: '将喂养与补剂加入待办', open: () => addMemo('喂养与补剂', `${guide.food}\n${guide.supplements}`) } : undefined} />
        <p><strong>阶段参考：</strong>{guide.food}</p>
        {recent && <div className="space-y-1 rounded-xl bg-sage-50 p-3 text-xs text-sage-800">
          <strong>{feedingRecordText(recent)}</strong>
          {recent.lastSolid && <p>最近一次辅食{recent.lastSolid.date < recent.start ? '（此前记录）' : ''}：{recent.lastSolid.date} · {recent.lastSolid.name || '未填名称'}</p>}
          <p>补剂记录：维生素 AD {recent.adDays} 天 · 维生素 D {recent.vitaminDDays} 天</p>
          <p>{feedingObservation(recent)}</p>
        </div>}
        <p>{guide.supplements}</p>
      </section>
      <section id="month-detail-issues" className={`${card} space-y-3`}>
        <GuideSectionHeading icon={ShieldCheck} title="常见问题、睡眠与安全" tone="text-brand-600"
          memo={edit ? { label: '将常见问题与安全加入待办', open: () => addMemo('常见问题与安全', `${guide.issues}\n${guide.sleep}\n${guide.oral}\n${guide.support}`) } : undefined} />
        <p>{guide.issues}</p>
        <div className="space-y-1"><h4 className="font-semibold">睡眠</h4><p>{guide.sleep}</p>
          {recent?.sleepText && <p className="text-xs text-sage-700">近 7 天：{recent.sleepText}</p>}
        </div>
        <div className="space-y-1"><h4 className="font-semibold">口腔</h4><p>{guide.oral}</p>
          {recent?.hasTooth && <p className="text-xs text-sage-700">已有出牙记录，可以把刷牙加入早晚照护流程。</p>}
        </div>
        <div className="space-y-1"><h4 className="font-semibold">家庭与安全</h4><p>{guide.support}</p></div>
        <aside className="space-y-2 rounded-xl bg-orange-50 p-3 text-sm text-foreground">
          <p><strong>建议咨询　</strong>{guide.consult}</p>
          <p className="text-brand-700"><strong>及时就医　</strong>{guide.urgent}</p>
        </aside>
        <details className="rounded-xl border border-border-soft p-3">
          <summary className="cursor-pointer font-semibold">暂缓展示与内容依据</summary>
          <button className={`${button} mt-2`} onClick={updateDeferred}>暂缓展示</button>
          <p className="mt-2 text-xs text-foreground-muted">内容依据 · 版本 {guide.version}</p>
          {guide.policy && <p className="mt-1 text-xs leading-5 text-foreground-soft">
            {guide.policy.region} · {guide.policy.ageRange} · 资料核对 {guide.policy.sourceCheckedOn} · {guide.policy.clinicalReview}。{guide.policy.scope}
          </p>}
          {guide.references.map(entry => <a key={entry.url} href={entry.url} target="_blank" rel="noreferrer" className="mt-2 block text-sage-700 underline">{entry.title}</a>)}
        </details>
      </section>
    </>}
    <section id="month-detail-vaccines" className={card}>
      <h3 className="mb-2 flex items-center gap-2 font-bold"><HeartPulse size={18} className="text-sage-700" />本月疫苗与儿保</h3>
      <MonthEvents node={node} today={today} open={drill} />
      {(node.checkups.length > 0 || node.bloodReminder) && <div className="mt-3 space-y-3">
        {node.checkups.map(visit => <CheckupPreparation key={visit.visitKey} node={visit} premature={premature} showTitle />)}
        {node.bloodReminder && <SharedBloodPreparation node={node.bloodReminder} premature={premature} />}
      </div>}
    </section>
    {node.month < 83 && <footer className="space-y-2 rounded-card bg-sage-50 p-4 text-sage-800">
      <h3 className="font-bold">下月提前看</h3>
      {guide && !deferred && <p>{guide.next}</p>}
      <button className="flex min-h-11 items-center gap-2 font-semibold" onClick={advance}>查看下个月 <ChevronRight size={16} /></button>
    </footer>}
  </>
}
