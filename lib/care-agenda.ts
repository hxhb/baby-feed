import { getBeijingTimeStr, shiftBeijingDate } from './beijing-date.ts'
import type { CheckupReport, GrowthReport } from './growth-service.ts'
import { growthAttention, type ItemDrawerTarget } from './growth-timeline.ts'

type Appointment = {
  kind: '复查' | '医生安排' | '家庭安排' | '儿保窗口' | '接种参考'
  date: string
  time?: string
  title: string
  target: Extract<ItemDrawerTarget, { id: string }>
  note?: string
}

export function careAgenda(report: GrowthReport, care?: CheckupReport | null) {
  const { today } = report
  const attention = growthAttention(report)
  const appointments: Appointment[] = []
  const horizon = shiftBeijingDate(today, 30)
  if (care && care.babyId === report.babyId) {
    for (const visit of care.nodes) {
      const note = care.notes.find(entry => entry.visitKey === visit.visitKey)
      const target = { kind: 'checkup' as const, id: visit.visitKey, month: visit.month }
      if (note?.followup && !note.reviewedOn) {
        appointments.push({ kind: '复查', date: note.followup, title: visit.title, target })
      } else if (!visit.visit && visit.start && visit.start <= horizon && visit.end && visit.end >= today) {
        appointments.push({ kind: '儿保窗口', date: visit.start, title: visit.title, target })
      }
    }
  }
  for (const item of report.items) {
    if (item.fact || (item.memo && !item.memo.completed)) continue
    const target = { kind: 'vaccine' as const, id: item.itemKey }
    if (item.override) {
      appointments.push({ kind: '医生安排', date: item.override.date, title: item.title, target })
    } else if (item.status === 'upcoming' && item.date <= horizon) {
      appointments.push({ kind: '接种参考', date: item.date, title: item.title, target })
    }
  }
  for (const memo of attention.agenda) {
    const differentDates = report.items.flatMap(item =>
      !item.fact && item.memo?.id === memo.id && item.override && item.override.date !== memo.date
        ? [`${item.title}：${item.override.date}`] : [])
    appointments.push({ kind: '家庭安排', date: memo.date, time: getBeijingTimeStr(memo.scheduledAt),
      note: differentDates.length ? `与医生安排不同，请核对（${differentDates.join('；')}）` : undefined,
      title: memo.title, target: { kind: 'memo', id: memo.id } })
  }
  const priority = (entry: Appointment) => {
    if (entry.date === today) return entry.kind === '复查' ? 0 : entry.kind === '医生安排' ? 1 : entry.kind === '家庭安排' ? 2 : 3
    if (entry.kind === '儿保窗口' && entry.date < today) return 4
    if (entry.date < today) return 5
    return 6
  }
  appointments.sort((left, right) => priority(left) - priority(right) ||
    (left.date < today ? right.date.localeCompare(left.date) : left.date.localeCompare(right.date)) ||
    (left.time ?? '').localeCompare(right.time ?? ''))
  const rows = appointments.map(entry => {
    const when = entry.date === today ? '今天' : entry.date
    const context = entry.date >= today ? '' : entry.kind === '儿保窗口' ? '起 · 窗口内' : ' · 请核对'
    return { ...entry, description: [`${when}${entry.time ? ` ${entry.time}` : ''}${context}`, entry.kind, entry.note].filter(Boolean).join(' · ') }
  })
  const pending = [
    attention.items.length ? `计划待核对 ${attention.items.length} 项` : '',
    attention.records.length ? `记录待核实 ${attention.records.length} 条` : '',
  ].filter(Boolean).join(' · ')
  const first = rows[0]
  const headline = first && (first.date <= horizon || !pending)
    ? `${first.description}：${first.title}`
    : pending
  return { rows, pending, headline, items: attention.items, records: attention.records }
}
