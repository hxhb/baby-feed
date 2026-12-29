import { reminderReport } from './growth-service'
import { growthBabyLabel, growthEvents } from './growth-event'
import { getBeijingHour } from './beijing-date'
import { prisma } from './prisma'
import { emitWebhookEvent } from './webhook-service'
import { logError } from './logger'
import { inGrowthPilot } from './growth-rollout'

export async function dispatchGrowthAlerts(now: Date) {
  if (process.env.GROWTH_ALERTS_ENABLED === 'false') return
  const members = await prisma.babyMember.findMany({
    where: { OR: [
      { growthBooking: true, baby: { growthLinks: { some: { memo: { completed: false, scheduledAt: {
        gte: now, lte: new Date(now.getTime() + 3600000),
      } } } } } },
      ...(getBeijingHour(now) === 9 ? [{ growthDue: true }, { monthAlert: true }, { checkupAlert: true }, { followupAlert: true }] : []),
    ] },
    select: { babyId: true, userId: true },
  })
  for (const { babyId, userId } of members) {
    if (!inGrowthPilot(babyId)) continue
    try {
      const plan = await reminderReport(prisma, babyId, userId, now)
      const babyName = growthBabyLabel(userId, babyId)
      for (const [eventId, title] of growthEvents(plan, userId, now)) {
        if (await prisma.webhookEvent.findUnique({ where: { id: eventId }, select: { id: true } })) continue
        await emitWebhookEvent(userId, 'reminder.fired', {
          data: { ruleId: eventId, ruleName: '成长日历', triggerType: 'growth', babyId, babyName, title: `${babyName} · ${title}`, body: null, context: {} },
        }, { eventId, skipFanout: true })
      }
    } catch (error) {
      logError('成长提醒生成失败', error)
    }
  }
}
