import { monthSummaries, guideVersion, correctedGuideAge, guideForMonth, summarizeStage } from './age-guidance.ts'
import { calendarAge, getBeijingDateStr } from './beijing-date.ts'
import type { CheckupReport, GrowthReport } from './growth-service.ts'
import type { ObservationReport } from './milestones.ts'
import type { GuideReport } from './guide-service.ts'
import { optionalReferenceStart } from './optional-vaccines.ts'
import { statsHref } from './stats-navigation.ts'

export type GrowthQuery = { month?: string; filter?: string; section?: string; view?: string }
export type LegacyGrowthTopic = 'vaccines' | 'checkups'
export type MonthDetailSection = 'changes' | 'play' | 'feeding' | 'issues' | 'vaccines'
export type VaccineItem = GrowthReport['items'][number]
export type OptionalItem = GrowthReport['optionalTargets'][number]
export type VaccineMemo = GrowthReport['agenda'][number]
export type VaccineRecord = GrowthReport['history'][number]
export type Visit = CheckupReport['nodes'][number]
export type Milestone = ObservationReport['records'][number]
export type GuideState = { guideKey: string; starred: boolean; read: boolean; deferred: boolean }
export type GrowthMembership = NonNullable<GrowthReport['membership']>
export type ItemDrawerTarget =
  | { kind: 'vaccine' | 'memo' | 'record' | 'checkup'; id: string; month?: number }
  | { kind: 'milestone'; month?: number; skill?: string }
export type DrawerTarget = ItemDrawerTarget
  | { kind: 'month'; month: number; section?: MonthDetailSection }
  | { kind: 'toolbox' | 'reminders' | 'attention' }

export const lastGuideMonth = monthSummaries.length - 1
export const clampMonth = (month: number) => Math.min(lastGuideMonth, Math.max(0, month))

export function normalizeGrowthQuery(query: GrowthQuery) {
  const topic: LegacyGrowthTopic | undefined = query.filter === 'vaccines' || query.filter === 'checkups' ? query.filter
    : query.filter === 'all' ? undefined : query.section === 'vaccines' ? 'vaccines' : query.section === 'care' ? 'checkups' : undefined
  const month = query.month && /^(?:[0-9]|[1-7]\d|8[0-3])$/.test(query.month) ? Number(query.month) : undefined
  return { topic, month }
}

export function growthHref(babyId: string, month?: number) {
  return statsHref('growth', babyId, month)
}

export const monthLabel = (month: number) => month === 0 ? '新生儿' : month < 12 ? `${month} 月龄`
  : `${Math.floor(month / 12)} 岁${month % 12 ? ` ${month % 12} 个月` : ''}`

export const monthRailLabel = (month: number) => month === 0 ? '新生儿' : month % 12 === 0 ? `${month / 12}岁`
  : month % 12 === 6 && month >= 12 ? `${Math.floor(month / 12)}岁半` : `${month}月`

export function shortGrowthCue(text: string, limit = 30) {
  const parts = text.match(/[^，；。！？]+[，；。！？]?/gu) ?? []
  let selected = parts[0] ?? text
  for (const part of parts.slice(1)) {
    if (selected.length >= 12 || selected.length + part.length > limit) break
    selected += part
  }
  return selected.replace(/[，；。！？]$/u, '')
}

export type TimelineVaccine = {
  target: VaccineItem | OptionalItem
  optional?: GrowthReport['optional'][number]
}

export type TimelineMonth = typeof monthSummaries[number] & {
  vaccines: TimelineVaccine[]
  memos: VaccineMemo[]
  records: VaccineRecord[]
  checkups: Visit[]
  bloodReminder?: Visit
  milestones: Milestone[]
  starred: boolean
  read: boolean
  deferred: boolean
  guidanceAvailable: boolean
  checkupsKnown: boolean
  observationsKnown: boolean
}

export function compatibleGuide(data: GuideReport | undefined, profile?: CheckupReport['profile'], birth?: string, profileRecorded?: boolean) {
  if (!data?.guide || !profile || data.month >= 24) return data
  const prematureGuide = data.guide.guidanceType ? data.guide.guidanceType === 'premature' : data.guide.audience.startsWith('早产儿')
  if (prematureGuide !== profile.premature) return undefined
  if (profileRecorded !== undefined && data.guide.guidanceType) {
    const expectedType = profile.premature ? 'premature' : profileRecorded ? 'term' : 'general'
    if (data.guide.guidanceType !== expectedType) return undefined
  }
  if (profile.premature && birth && data.today) {
    const expectedCorrected = correctedGuideAge(birth, data.today, profile)
    const actualCorrected = data.guide.corrected ?? null
    if ((expectedCorrected?.months ?? null) !== (actualCorrected?.months ?? null) ||
      (expectedCorrected?.days ?? null) !== (actualCorrected?.days ?? null)) return undefined
  }
  return data
}

export function guidanceSummaryForMonth(month: number, birth: string, today: string, profile?: CheckupReport['profile'], authority?: GuideReport, profileRecorded?: boolean) {
  const guide = compatibleGuide(authority, profile, birth, profileRecorded)
  const applicable = guide ? guide.guide : profile ? guideForMonth(month, birth, today, profile) : null
  if (applicable) return { ...summarizeStage(applicable), guidanceAvailable: true }
  return {
    month, title: '月龄参考', signs: '', play: '', food: '', issues: '', support: '', next: '',
    digest: { changes: '', play: '', feeding: '', issues: '' }, guidanceAvailable: false,
  }
}

export function buildGrowthTimeline(report: GrowthReport, checkups?: CheckupReport | null,
  observations?: ObservationReport | null, states: GuideState[] = [], guides: (GuideReport | undefined)[] = [], profileConfirmed = true): TimelineMonth[] {
  const nodes: TimelineMonth[] = monthSummaries.map(summary => {
    const guide = compatibleGuide(guides.find(entry => entry?.month === summary.month && entry.babyId === report.babyId), checkups?.profile, report.birth, checkups?.profileRecorded)
    const state = states.find(entry => entry.guideKey === `${guideVersion}:${summary.month}`)
    return {
      ...guidanceSummaryForMonth(summary.month, report.birth, report.today, profileConfirmed ? checkups?.profile : undefined, guide, checkups?.profileRecorded),
      vaccines: [], memos: [], records: [], checkups: [], milestones: [],
      checkupsKnown: !!checkups, observationsKnown: !!observations,
      starred: !!state?.starred, read: !!state?.read, deferred: !!state?.deferred,
    }
  })
  const monthOf = (date?: string | null) => date ? calendarAge(report.birth, date)?.months : undefined
  for (const target of report.items) nodes[target.displayMonth]?.vaccines.push({ target })
  for (const optional of report.optional) {
    if (!['有意接种', '已开始', '已完成'].includes(optional.preference)) continue
    for (const target of report.optionalTargets.filter(entry => entry.itemKey.startsWith(`optional:${optional.code}:`))) {
      const evidence = target.itemKey !== optional.bookingKey ? optional.evidence[Number(target.itemKey.split(':').at(-1)) - 1] : undefined
      const month = monthOf(target.fact?.date ?? evidence?.date ?? (target.memo ? getBeijingDateStr(target.memo.scheduledAt) : optional.start))
        ?? monthOf(optional.evidence.at(-1)?.date) ?? monthOf(optionalReferenceStart(report.birth, optional.code))
      if (month !== undefined) nodes[month]?.vaccines.push({ target, optional })
    }
  }
  for (const memo of report.agenda) {
    const month = monthOf(memo.date)
    if (month !== undefined) nodes[month]?.memos.push(memo)
  }
  for (const record of report.history) {
    const month = monthOf(record.date)
    if (month !== undefined) nodes[month]?.records.push(record)
  }
  for (const visit of checkups?.nodes ?? []) {
    nodes[visit.month]?.checkups.push(visit)
    if (visit.visitKey === 'month:6' && visit.items.some(item => item.itemKey === 'blood:6-8' && (!item.result || item.result.pending || item.outside))) {
      nodes[7].bloodReminder = visit
    }
  }
  for (const entry of observations?.records ?? []) {
    if (entry.age) nodes[entry.age.months]?.milestones.push(entry)
  }
  return nodes
}

export const hasVaccines = (node: TimelineMonth) => Boolean(node.vaccines.length || node.records.length || node.memos.length)
export const hasCheckups = (node: TimelineMonth) => Boolean(node.checkups.length || node.bloodReminder)

export function visibleTimelineMonths(nodes: TimelineMonth[], current: number, selected?: number) {
  return nodes.filter(node => node.month <= 12 || hasVaccines(node) || hasCheckups(node) || node.milestones.length > 0 ||
    node.starred || node.month === selected || (node.month >= current - 1 && node.month <= current + 2))
}

export function legacyGrowthMonth(nodes: TimelineMonth[], current: number, topic?: LegacyGrowthTopic) {
  const nearest = (matches: TimelineMonth[]) => matches.find(node => node.month >= current)?.month ?? matches.at(-1)?.month
  if (topic === 'checkups') return nearest(nodes.filter(hasCheckups))
  if (topic === 'vaccines') {
    const planned = nodes.filter(node => node.memos.some(memo => !memo.completed))
    const attention = nodes.filter(node => node.records.some(record => record.issue) ||
      node.vaccines.some(({ target }) => !target.fact && ('status' in target ? target.status === 'check' || target.status === 'review' : true)))
    return nearest(planned) ?? nearest(attention) ?? nearest(nodes.filter(hasVaccines))
  }
}

export function resolveGrowthHash(nodes: TimelineMonth[], hash: string): { month: number; drawer: DrawerTarget } | undefined {
  let key: string
  try { key = decodeURIComponent(hash.replace(/^#/, '')) } catch { return undefined }
  for (const node of nodes) {
    const visit = node.checkups.find(entry => `checkup-${entry.visitKey}` === key)
    if (visit) return { month: node.month, drawer: { kind: 'checkup', id: visit.visitKey, month: node.month } }
    const memo = node.memos.find(entry => `memo-${entry.id}` === key)
    if (memo) return { month: node.month, drawer: { kind: 'memo', id: memo.id } }
    if (node.vaccines.some(entry => entry.target.itemKey === key)) return { month: node.month, drawer: { kind: 'vaccine', id: key } }
  }
}

export function growthAttention(report: GrowthReport) {
  const agenda = report.agenda.filter(entry => !entry.completed)
  const next = agenda.find(entry => entry.date >= report.today) ?? agenda[0]
  const items = report.items.filter(item => !item.fact && !item.override && (!item.memo || item.memo.completed) &&
    item.date <= report.today && (item.status === 'review' || item.status === 'check'))
  const records = report.history.filter(entry => entry.issue)
  return { next, agenda, items, records, hasAttention: !!(agenda.length || items.length || records.length) }
}

export function correctedAge(report: GrowthReport, profile?: CheckupReport['profile']) {
  return report.age && report.age.months < 24 ? correctedGuideAge(report.birth, report.today, profile) : null
}

export function growthAlertPatch(body: Record<string, unknown>): Partial<GrowthMembership> {
  if (body.action !== 'alerts') return {}
  return {
    ...(typeof body.due === 'boolean' ? { growthDue: body.due } : {}),
    ...(typeof body.booking === 'boolean' ? { growthBooking: body.booking } : {}),
    ...(typeof body.checkupAlert === 'boolean' ? { checkupAlert: body.checkupAlert } : {}),
    ...(typeof body.monthAlert === 'boolean' ? { monthAlert: body.monthAlert } : {}),
    ...(typeof body.followupAlert === 'boolean' ? { followupAlert: body.followupAlert } : {}),
  }
}
