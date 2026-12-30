'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, ChevronRight, X } from 'lucide-react'
import AdaptiveDialog from '@/components/AdaptiveDialog'
import type { CheckupReport, GrowthReport } from '@/lib/growth-service'
import type { ObservationReport } from '@/lib/milestones'
import type { GuideReport } from '@/lib/guide-service'
import { guideVersion } from '@/lib/age-guidance'
import { monthLabel, type DrawerTarget, type GuideState, type ItemDrawerTarget, type TimelineMonth } from '@/lib/growth-timeline'
import { careAgenda } from '@/lib/care-agenda'
import { CareProfileEditor, CheckupDetail, VisitOverview } from './CarePanels'
import { Development } from './Development'
import { MemoDetail, OptionalVaccines, RecordDetail, VaccineDetail, VaccineHistory } from './Vaccines'
import { button, card, type Compose, type Save } from './growth-ui'
import MonthGuideDetail, { MonthGuideActions } from './MonthGuideDetail'

function Drawer({ title, close, busy, notice, noticeTone = 'info', children, bodyRef, back, backLabel, headerExtra }: {
  title: string; close: () => void; busy: boolean; notice: string; noticeTone?: 'info' | 'success' | 'error'; children: ReactNode; bodyRef: RefObject<HTMLDivElement>;
  back?: () => void; backLabel?: string; headerExtra?: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.querySelector<HTMLElement>('[data-drawer-close]')?.focus()
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); return }
      if (event.key !== 'Tab') return
      const focusable = Array.from(panel.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary'
      ) ?? []).filter(element => element.getClientRects().length > 0)
      const first = focusable[0], last = focusable.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKey)
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    }
  }, [])
  return <AdaptiveDialog ref={panel} labelledBy="growth-drawer-title" onDismiss={close} zIndexClassName="z-[75]" maxWidthClassName="sm:max-w-[660px]">
    <header className="border-b border-border-soft px-4 py-2">
      {back && <button type="button" data-drawer-back className="flex min-h-10 items-center gap-2 text-sm font-semibold text-sage-700" onClick={back}><ArrowLeft size={16} />返回 {backLabel}</button>}
      <div className="flex items-center justify-between gap-3">
        <h2 id="growth-drawer-title" className="min-w-0 text-lg font-bold">{title}</h2>
        <button type="button" data-drawer-close aria-label="关闭详情" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-muted" onClick={close}><X size={20} /></button>
      </div>
      {headerExtra && <fieldset disabled={busy} className="min-w-0 pb-1">{headerExtra}</fieldset>}
    </header>
    {notice && <p role={noticeTone === 'error' ? 'alert' : 'status'} className={`border-b px-4 py-2 text-xs font-medium ${
      noticeTone === 'error'
        ? 'border-red-200 bg-red-50 text-red-700'
        : noticeTone === 'success'
          ? 'border-sage-200 bg-sage-50 text-sage-800'
          : 'border-border-soft bg-surface-muted text-foreground-soft'
    }`}>{notice}</p>}
    <div ref={bodyRef} className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-4">
      <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm leading-relaxed">{children}</fieldset>
    </div>
  </AdaptiveDialog>
}

const reminders = [
  ['growthDue', '疫苗到龄或医生安排日核对'], ['growthBooking', '已关联家庭安排前一小时'],
  ['checkupAlert', '儿保随访窗口开始'], ['followupAlert', '医生安排的复查日'], ['monthAlert', '进入新月龄'],
] as const

function Reminders({ report, save }: { report: GrowthReport; save: Save }) {
  const membership = report.membership
  if (!membership) return <p>暂无成员资料。</p>
  return <>
    <p className="text-xs text-foreground-muted">通过已配置的通知渠道发送，仅影响你自己。</p>
    {report.reminderAlias && <p className="text-xs text-foreground-soft">你收到的成长和测温提醒使用代号「{report.reminderAlias}」，不显示宝宝姓名。</p>}
    {reminders.map(([key, label]) => <label key={key} className="flex min-h-11 items-center justify-between border-b border-border-soft">
      {label}<input type="checkbox" className="size-5 accent-brand-500" checked={membership[key]} onChange={event => {
        const updated = { ...membership, [key]: event.target.checked }
        void save({ action: 'alerts', due: updated.growthDue, booking: updated.growthBooking, checkupAlert: updated.checkupAlert,
          monthAlert: updated.monthAlert, followupAlert: updated.followupAlert })
      }} />
    </label>)}
  </>
}

function AttentionDetails({ report, checkups, open }: { report: GrowthReport; checkups?: CheckupReport | null; open: (target: ItemDrawerTarget) => void }) {
  const attention = careAgenda(report, checkups)
  const groups = [
    { title: '日程与随访', rows: attention.rows.map(row => ({ ...row, key: `${row.kind}:${row.target.id}` })) },
    { title: '计划待核对', rows: attention.items.map(item => ({ key: item.itemKey, title: item.title, description: item.reason,
      target: { kind: 'vaccine' as const, id: item.itemKey } })) },
    { title: '接种记录待核实', rows: attention.records.map(record => ({ key: record.id, title: record.vaccineName || '接种记录',
      description: `${record.date} · ${record.issue}`, target: { kind: 'record' as const, id: record.id } })) },
  ]
  return <>
    <p className="text-xs leading-5 text-foreground-muted">家庭安排不等于医院挂号。儿保窗口与接种参考展示未来 30 天内的节点，不代表漏做或漏种。</p>
    {!checkups && <p className="text-xs text-amber-800">儿保和复查资料暂未读取，请返回后重试。</p>}
    {groups.map(group => <section key={group.title} className={card}>
      <h3 className="font-semibold">{group.title} · {group.rows.length}</h3>
      {!group.rows.length && <p className="mt-2 text-xs text-foreground-muted">暂无此类记录。</p>}
      {group.rows.map(row => <button type="button" key={row.key} onClick={() => open(row.target)}
        className="flex min-h-11 w-full items-center gap-2 border-b border-border-soft py-2 text-left last:border-0">
        <span className="min-w-0 flex-1"><span className="block break-words font-medium">{row.title}</span>
          <span className="block break-words text-xs text-foreground-muted">{row.description}</span></span>
        <ChevronRight size={16} className="shrink-0 text-foreground-muted" />
      </button>)}
    </section>)}
  </>
}

const tools = [['optional', '自费疫苗'], ['summary', '就诊摘要'], ['history', '接种记录'], ['profile', '资料与收藏']] as const
function Toolbox({ report, checkups, states, edit, save, compose, focus, close }: {
  report: GrowthReport; checkups?: CheckupReport | null; states: GuideState[]; edit: boolean; save: Save; compose: Compose;
  focus: (month: number) => void; close: () => void
}) {
  const [tool, select] = useState<typeof tools[number][0]>(checkups?.profileRecorded === false ? 'profile' : 'optional')
  const props = { plan: report, edit, save, compose }
  return <>
    <div className="grid grid-cols-2 gap-1 rounded-2xl border border-orange-100/80 bg-surface-muted p-1 sm:grid-cols-4">
      {tools.map(([key, label]) => <button key={key} aria-pressed={tool === key} className={`min-h-10 rounded-xl px-2 text-sm font-medium transition-colors ${tool === key ? 'bg-surface font-semibold text-foreground shadow-card' : 'text-foreground-muted hover:text-foreground'}`} onClick={() => select(key)}>{label}</button>)}
    </div>
    {tool === 'optional' && <OptionalVaccines {...props} />}
    {tool === 'summary' && <VisitOverview babyId={report.babyId} />}
    {tool === 'history' && <VaccineHistory {...props} />}
    {tool === 'profile' && <>
      {checkups ? <CareProfileEditor report={checkups} edit={edit} save={save} /> : <p>儿保资料暂不可用。</p>}
      <h3 className="font-semibold">我的收藏</h3>
      <div className="flex flex-wrap gap-2">
        {states.filter(state => state.starred && state.guideKey.startsWith(`${guideVersion}:`)).map(state => {
          const month = Number(state.guideKey.split(':')[1])
          return <button key={state.guideKey} className={button} onClick={() => { close(); focus(month) }}>{monthLabel(month)} ›</button>
        })}
        {!states.some(state => state.starred) && <p className="text-foreground-muted">暂无收藏，可在月龄卡片中收藏指南。</p>}
      </div>
    </>}
  </>
}

export default function GrowthDrawers({ drawer, report, checkups, observations, states, month, nodes, guide, guideError, retryGuide, openMonth, edit, save, compose, focus, close, busy, notice, noticeTone }: {
  drawer: DrawerTarget; report: GrowthReport; checkups?: CheckupReport | null; observations?: ObservationReport | null;
  states: GuideState[]; month: number; nodes: TimelineMonth[]; guide?: GuideReport; guideError: boolean; retryGuide: () => void;
  openMonth: (month: number) => void; edit: boolean; save: Save; compose: Compose; focus: (month: number) => void;
  close: () => void; busy: boolean; notice: string; noticeTone?: 'info' | 'success' | 'error'
}) {
  const [drilldown, setDrilldown] = useState<ItemDrawerTarget>()
  const bodyRef = useRef<HTMLDivElement>(null)
  const returnScroll = useRef(0)
  const expandedMonth = useRef<number>()
  const restore = useRef(false)
  const pendingDrill = useRef(false)
  const sectionScrolled = useRef('')
  const activeDrawer = (drawer.kind === 'month' || drawer.kind === 'attention') && drilldown ? drilldown : drawer
  const drill = (target: ItemDrawerTarget) => {
    returnScroll.current = bodyRef.current?.scrollTop ?? 0
    expandedMonth.current = drawer.kind === 'month' && bodyRef.current?.querySelector('#month-detail-changes details[open]') ? drawer.month : undefined
    pendingDrill.current = true
    setDrilldown(target)
  }
  const back = () => {
    restore.current = true
    setDrilldown(undefined)
  }
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    if (pendingDrill.current) {
      pendingDrill.current = false
      body.scrollTop = 0
      body.closest('[role="dialog"]')?.querySelector<HTMLElement>('[data-drawer-back]')?.focus({ preventScroll: true })
      return
    }
    if (restore.current) {
      restore.current = false
      if (drawer.kind === 'month' && expandedMonth.current === drawer.month) {
        const observations = body.querySelector<HTMLDetailsElement>('#month-detail-changes details')
        if (observations) observations.open = true
      }
      body.scrollTop = returnScroll.current
      body.closest('[role="dialog"]')?.querySelector<HTMLElement>('[data-drawer-close]')?.focus({ preventScroll: true })
      return
    }
    if (drawer.kind !== 'month' || drilldown || (!guide && !guideError)) return
    const key = `${drawer.month}:${drawer.section ?? ''}`
    if (sectionScrolled.current === key) return
    sectionScrolled.current = key
    const section = drawer.section && body.querySelector<HTMLElement>(`#month-detail-${drawer.section}`)
    body.scrollTo({ top: section ? body.scrollTop + section.getBoundingClientRect().top - body.getBoundingClientRect().top - 12 : 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [drawer, drilldown, guide, guideError])
  let title: string = '成长详情'
  let content: ReactNode = <p>未找到对应资料，请刷新后重试。</p>
  let headerExtra: ReactNode
  const props = { plan: report, edit, save, compose }
  if (activeDrawer.kind === 'month') {
    const node = nodes[activeDrawer.month]
    title = `${monthLabel(activeDrawer.month)} · ${guide?.guide?.title ?? node?.title ?? '月龄指南'}`
    headerExtra = <MonthGuideActions data={guide} states={states} save={save} />
    if (node) content = <MonthGuideDetail key={node.month} currentMonth={report.age?.months ?? -1} {...{ node, today: report.today, babyId: report.babyId, data: guide, states, error: guideError, retry: retryGuide, drill, edit, save, compose }} premature={checkups?.profile.premature}
      advance={() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; openMonth(node.month + 1) }} />
  } else if (activeDrawer.kind === 'attention') {
    title = '近期安排与核对'
    content = <AttentionDetails report={report} checkups={checkups} open={drill} />
  } else if (activeDrawer.kind === 'vaccine') {
    const target = [...report.items, ...report.optionalTargets].find(entry => entry.itemKey === activeDrawer.id)
    title = target?.title ?? '疫苗详情'
    if (target) content = <VaccineDetail {...props} target={target} />
  } else if (activeDrawer.kind === 'memo') {
    const memo = report.agenda.find(entry => entry.id === activeDrawer.id)
    title = '接种待办'
    if (memo) content = <MemoDetail {...props} memo={memo} />
  } else if (activeDrawer.kind === 'record') {
    const entry = report.history.find(entry => entry.id === activeDrawer.id)
    title = '实际接种记录'
    if (entry) content = <RecordDetail {...props} entry={entry} />
  } else if (activeDrawer.kind === 'checkup') {
    const node = checkups?.nodes.find(entry => entry.visitKey === activeDrawer.id)
    title = node?.title ?? '儿保详情'
    if (node && checkups) content = <CheckupDetail {...{ node, report: checkups, edit, save, compose }} />
  } else if (activeDrawer.kind === 'milestone') {
    title = '发育瞬间'
    if (observations) content = <Development data={observations} babyId={report.babyId} birth={report.birth} today={report.today} month={activeDrawer.month ?? month} initialSkill={activeDrawer.skill} {...{ edit, save, compose }} />
  } else if (activeDrawer.kind === 'reminders') {
    title = '我的成长提醒'
    content = <Reminders report={report} save={save} />
  } else if (activeDrawer.kind === 'toolbox') {
    title = '成长档案'
    content = <Toolbox {...{ report, checkups, states, edit, save, compose, focus, close }} />
  }
  return <Drawer {...{ title, close, busy, notice, noticeTone, bodyRef, headerExtra }} back={drilldown ? back : undefined}
    backLabel={drawer.kind === 'month' ? monthLabel(drawer.month) : drawer.kind === 'attention' ? '近期安排与核对' : undefined}>{content}</Drawer>
}
