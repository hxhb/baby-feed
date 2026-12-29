import { createHash } from 'node:crypto'
import { growthAlerts } from './growth-alerts.ts'

export function growthBabyLabel(userId: string, babyId: string) {
  const alias = createHash('sha256').update(JSON.stringify(['growth-label', userId, babyId])).digest('hex').slice(0, 8)
  return `宝宝 ${alias}`
}

export function growthEvents(
  report: Parameters<typeof growthAlerts>[0],
  userId: string,
  now: Date,
  options?: { ignoreTimeWindow?: boolean },
) {
  const events = new Map<string, string>()
  for (const [key, title] of growthAlerts(report, now, options)) {
    const eventId = createHash('sha256').update(JSON.stringify(['growth', userId, report.babyId, key])).digest('hex')
    events.set(eventId, title)
  }
  return events
}
