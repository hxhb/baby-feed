import type { TimelineMonth, TimelineVaccine, Visit } from './growth-timeline.ts'
import { getBeijingDateStr } from './beijing-date.ts'

const shortDate = (date: string) => date.slice(5).replace('-', '/')

export function vaccineStatus({ target, optional }: TimelineVaccine, today: string) {
  if (target.fact) return { label: '有接种依据 ✓', tone: 'done' }
  if (target.memo && !target.memo.completed) {
    const date = getBeijingDateStr(target.memo.scheduledAt)
    return { label: date < today ? '家庭安排已过 · 核对' : `家庭安排 ${shortDate(date)}`, tone: date < today ? 'attention' : 'pending' }
  }
  if ('status' in target) {
    if (target.override) {
      const date = target.override.date
      return { label: `医生安排 ${shortDate(date)}${date < today ? ' · 核对' : ''}`, tone: date <= today ? 'attention' : 'pending' }
    }
    if (target.status === 'check' || target.status === 'review') {
      return target.date <= today ? { label: '计划待核对', tone: 'attention' } : { label: '参考待核对', tone: 'pending' }
    }
    return { label: target.status === 'projected' ? '预计参考' : '待到参考年龄', tone: 'pending' }
  }
  return { label: optional?.preference === '已完成' ? '意向完成 · 非接种凭证' : optional?.start ? '自选参考' : '自选待核对', tone: 'pending' }
}

export function visitStatus(visit: Visit, today: string) {
  if (visit.visit) return { label: '已到访 ✓', tone: 'done' }
  if (!visit.start) return { label: '待补资料', tone: 'attention' }
  if (visit.start <= today && (!visit.end || today <= visit.end)) return { label: '窗口期', tone: 'attention' }
  return visit.end && visit.end < today ? { label: '到访记录待核对', tone: 'attention' } : { label: '参考随访', tone: 'pending' }
}

export function summarizeMonthEvents(node: TimelineMonth, today: string, current: number) {
  const attention: string[] = []
  const recorded: string[] = []
  const reference: string[] = []
  const count = (list: string[], size: number, text: string, unit = '项') => { if (size) list.push(`${text} ${size}${unit}`) }
  const pendingMemos = node.memos.filter(memo => !memo.completed)
  count(attention, pendingMemos.filter(memo => memo.date <= today).length, '家庭安排待核对')
  count(reference, pendingMemos.filter(memo => memo.date > today).length, '家庭安排')
  const issues = new Set(node.records.filter(record => record.issue).map(record => record.id))
  const facts = new Set(node.records.filter(record => !record.issue).map(record => record.id))
  const unlinked = node.vaccines.filter(entry => !entry.target.fact && (!entry.target.memo || entry.target.memo.completed))
  for (const entry of node.vaccines) if (entry.target.fact && !issues.has(entry.target.fact.id)) facts.add(entry.target.fact.id)
  count(attention, issues.size, '接种记录待核实', '条')
  const adjusted = unlinked.flatMap(({ target }) => 'override' in target && target.override ? [target.override.date] : [])
  for (const date of new Set(adjusted)) (date <= today ? attention : reference).push(`医生安排 ${shortDate(date)}`)
  const plans = unlinked.filter(entry => 'status' in entry.target && !entry.target.override)
  const duePlans = plans.filter(entry => 'status' in entry.target && entry.target.date <= today && (entry.target.status === 'check' || entry.target.status === 'review'))
  count(attention, duePlans.length, '计划待核对')
  count(reference, plans.length - duePlans.length, '接种参考')
  count(reference, unlinked.filter(entry => !('status' in entry.target) && entry.optional?.preference !== '已完成').length, '自选参考')
  count(recorded, facts.size, '接种记录', '条')
  const completedVisits = new Set(node.checkups.filter(visit => visit.visit).map(visit => visit.visitKey)).size
  count(recorded, completedVisits, '已到访', '次')
  const pendingVisits = node.checkups.filter(visit => !visit.visit)
  count(attention, pendingVisits.filter(visit => !visit.start || visit.start <= today).length, '儿保安排待核对')
  count(reference, pendingVisits.filter(visit => visit.start && visit.start > today).length, '儿保参考')
  if (node.bloodReminder) {
    const result = node.bloodReminder.items.find(item => item.itemKey === 'blood:6-8')?.result
    const text = result?.pending ? '阶段血检结果待出' : '阶段血检待核对'
    if (node.month <= current) attention.push(text)
    else reference.push('阶段血检参考')
  }
  const hasRecorded = !!(facts.size || completedVisits)
  count(recorded, node.milestones.length, '发育观察', '条')
  return { attention, recorded, reference, hasAttention: attention.length > 0, hasRecorded, hasMilestones: node.milestones.length > 0 }
}
