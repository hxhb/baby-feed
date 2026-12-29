import { getBeijingDateStr, getBeijingHour } from './beijing-date.ts'
import type { GrowthReport } from './growth-service.ts'
import type { Checkup } from './checkups.ts'

export function growthAlerts(
  plan: GrowthReport & { checkups?: Checkup[]; followups?: { visitKey: string; followup: string | null }[] },
  now: Date,
  options?: { ignoreTimeWindow?: boolean },
) {
  const alerts = new Map<string, string>()
  if (!plan.membership || !plan.age || plan.age.months >= 84) return alerts
  const today = getBeijingDateStr(now)
  const ignoreWindow = options?.ignoreTimeWindow === true
  const morning = ignoreWindow || getBeijingHour(now) === 9
  if (morning && plan.membership.followupAlert) {
    for (const entry of plan.followups ?? []) {
      if (entry.followup === today) alerts.set(`followup:${entry.visitKey}:${today}`, '今天有复查安排，请查看成长日历')
    }
  }
  if (morning && plan.membership.monthAlert && plan.age.days === 0 && plan.age.months >= 1) {
    alerts.set(`month:${today}`, '新月龄指南已更新，看看本月重点与下月准备')
  }
  if (morning && plan.membership.checkupAlert) {
    for (const visit of plan.checkups ?? []) {
      if (!visit.visit && visit.start === today) alerts.set(`checkup:${visit.visitKey}:${today}`, '近期有儿保随访，请查看成长日历')
    }
  }
  const targets: { fact: unknown; memo: GrowthReport['items'][number]['memo']; status?: string; override?: { date: string } | null; date?: string }[] =
    [...plan.items, ...(plan.optionalTargets ?? [])]
  for (const item of targets) {
    if (item.fact) continue
    if (item.memo && !item.memo.completed) {
      const time = Date.parse(item.memo.scheduledAt)
      if (plan.membership.growthBooking && now.getTime() >= time - 3600000 && (ignoreWindow || now.getTime() <= time)) {
        alerts.set(`booking:${item.memo.id}:${time}`, '您有一项即将开始的成长预约，请查看待办')
      }
    } else if (plan.membership.growthDue && morning) {
      if (item.override?.date === today) {
        alerts.set(`doctor:${today}`, '今天有医生安排的接种事项，请核对接种证和门诊安排')
      } else if (!item.override && item.status === 'check' && item.date === today) {
        alerts.set(`due:${today}`, '成长日历有新的月龄节点，请核对接种证')
      }
    }
  }
  if (alerts.has(`doctor:${today}`)) alerts.delete(`due:${today}`)
  return alerts
}
