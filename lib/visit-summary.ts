import { getBeijingTodayStr, shiftBeijingDate } from './beijing-date'
import { measurements } from './checkups'
import { getBabyStatsReport, getGrowthMeasurementHistory } from './stats-service'
import { prisma } from './prisma'

export async function visitSummary(babyId: string, now = new Date()) {
  const today = getBeijingTodayStr(now)
  const start = shiftBeijingDate(today, -6)
  const [stats, trends, vaccines] = await Promise.all([
    getBabyStatsReport(babyId, { startDateStr: start, endDateStr: today, todayStr: today, includeHistory: false, now }),
    Promise.all(measurements.map(async ({ field, label, unit }) => {
      const rows = await getGrowthMeasurementHistory(babyId, field, { asOf: now, limit: 3, order: 'desc' })
      return { field, label, unit, values: rows.map(row => ({ date: row.date, value: row.value })) }
    })),
    prisma.healthRecord.findMany({ where: { babyId, type: 'VACCINE', recordedAt: { lte: now } },
      select: { id: true, vaccineName: true, vaccineDoseNumber: true, recordedAt: true }, orderBy: { recordedAt: 'desc' } }),
  ])
  if (!stats) throw new Error('无法获取就诊摘要')
  return { babyId, start, today, trends, vaccines, metrics: stats.summary }
}
export type VisitSummary = Awaited<ReturnType<typeof visitSummary>>
