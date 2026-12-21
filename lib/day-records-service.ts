import { prisma } from './prisma'
import { buildSleepAwareOrClause, getBeijingDayRange, SLEEP_QUERY_PADDING_MS } from './api-helpers'
import { summarizeDayMetrics } from './daily-metrics'
import type { StatsDayIncludeToken } from './stats-query'
import { groupToothEruptionsByRecord } from './tooth-eruptions'

export async function loadDayRecords(babyId: string, dateStr: string, includes: ReadonlySet<StatsDayIncludeToken>) {
  const { start: dayStart, end: dayEnd } = getBeijingDayRange(dateStr)
  const [feedingRecords, healthRecords, sleepCycleRecords] = await Promise.all([
    prisma.feedingRecord.findMany({
      where: {
        babyId,
        startTime: {
          gte: dayStart,
          lte: dayEnd,
        },
      },
      orderBy: { startTime: 'desc' },
    }),
    prisma.healthRecord.findMany({
      where: {
        babyId,
        OR: buildSleepAwareOrClause(dayStart, dayEnd),
      },
      orderBy: { recordedAt: 'desc' },
    }),
    includes.has('sleepCycle')
      ? prisma.healthRecord.findMany({
          where: {
            babyId,
            type: 'SLEEP',
            OR: buildSleepAwareOrClause(dayStart, dayEnd, SLEEP_QUERY_PADDING_MS),
          },
          orderBy: { sleepStartTime: 'asc' },
          select: {
            id: true,
            type: true,
            recordedAt: true,
            sleepStartTime: true,
            sleepEndTime: true,
            sleepQuality: true,
            notes: true,
          },
        })
      : Promise.resolve(null),
  ])
  const summary = summarizeDayMetrics(feedingRecords, healthRecords, dateStr, {
    sleepSourceRecords: sleepCycleRecords ?? healthRecords,
  })
  if (!includes.has('health')) return { feedingRecords, healthRecords, summary }
  const toothRecordIds = healthRecords.filter(record => record.type === 'TOOTH_ERUPTION').map(record => record.id)
  const toothRows = toothRecordIds.length ? await prisma.toothEruption.findMany({
    where: { healthRecordId: { in: toothRecordIds } },
    select: { healthRecordId: true, toothCode: true },
  }) : []
  const toothByRecord = groupToothEruptionsByRecord(toothRows)
  return {
    feedingRecords, summary,
    healthRecords: healthRecords.map(record => ({ ...record, toothEruptions: toothByRecord.get(record.id) ?? [] })),
  }
}
