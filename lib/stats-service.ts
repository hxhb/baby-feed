/**
 * 统一服务端统计数据加载与组装服务。
 *
 * 被 app/api/stats/route.ts（HTTP API）与 lib/server-stats.ts（SSR 预加载）
 * 共同调用，确保首屏预加载与客户端切换区间时的原始查询与输出口径 100% 一致。
 */

import { prisma } from '@/lib/prisma'
import {
  buildSleepAwareOrClause,
  getBeijingDateStr,
  getBeijingDayRange,
  SLEEP_QUERY_PADDING_MS,
} from '@/lib/api-helpers'
import {
  buildStatsRangeAggregation,
  type DailyStatsRow,
  type StatsRangeTotals,
} from '@/lib/daily-metrics'
import type { NightSleepEntry, SleepCycleDay } from '@/lib/sleep-trend'

export interface StatsReportBaby {
  id: string
  name: string
  birthDate: string
  gender: string
  createdAt: string
  updatedAt: string
  createdBy: string
}

export interface BabyStatsReport {
  baby: StatsReportBaby
  todayStats: DailyStatsRow
  lastDays: DailyStatsRow[]
  totalStats: StatsRangeTotals
  weightTrend?: {
    date: string
    recordedAt: string
    weight: number
  }[]
  heightTrend?: {
    date: string
    recordedAt: string
    height: number
  }[]
  vaccineRecords?: {
    id: string
    vaccineName: string
    vaccineManufacturer: string | null
    date: string
    recordedAt: string
    notes: string | null
    vaccineDoseNumber: number | null
    vaccineTotalDoses: number | null
  }[]
  toothEruptionRecords?: {
    id: string
    date: string
    recordedAt: string
    createdAt: string
    notes: string | null
    toothEruptions: { toothCode: string }[]
  }[]
  medicationRecords: {
    id: string
    medicationName: string
    medicationDose: string | null
    date: string
    recordedAt: string
    notes: string | null
  }[]
  memoRecords?: {
    id: string
    title: string
    content: string | null
    scheduledAt: string
    completed: boolean
    completedAt: string | null
  }[]
  feedingIntervals: number[]
  feedingHeatmap: { date: string; hour: number; count: number }[]
  babyBirthDate: string | null
  babyGender: string | null
  nightSleepTrend: NightSleepEntry[]
  sleepCycleTrend: SleepCycleDay[]
}

export interface FullBabyStatsReport extends BabyStatsReport {
  weightTrend: NonNullable<BabyStatsReport['weightTrend']>
  heightTrend: NonNullable<BabyStatsReport['heightTrend']>
  vaccineRecords: NonNullable<BabyStatsReport['vaccineRecords']>
  toothEruptionRecords: NonNullable<BabyStatsReport['toothEruptionRecords']>
  memoRecords: NonNullable<BabyStatsReport['memoRecords']>
}

export async function getBabyStatsReport(
  babyId: string,
  options: {
    startDateStr: string
    endDateStr: string
    todayStr: string
    includeHistory?: true
  },
): Promise<FullBabyStatsReport | null>
export async function getBabyStatsReport(
  babyId: string,
  options: {
    startDateStr: string
    endDateStr: string
    todayStr: string
    includeHistory: boolean
  },
): Promise<BabyStatsReport | null>
export async function getBabyStatsReport(
  babyId: string,
  options: {
    startDateStr: string
    endDateStr: string
    todayStr: string
    includeHistory?: boolean
  },
): Promise<BabyStatsReport | null> {
  const { startDateStr, endDateStr, todayStr, includeHistory = true } = options

  const baby = await prisma.baby.findUnique({
    where: { id: babyId },
    select: {
      id: true,
      name: true,
      birthDate: true,
      gender: true,
      createdAt: true,
      updatedAt: true,
      createdBy: true,
    },
  })

  if (!baby) {
    return null
  }

  const { start: rangeStart } = getBeijingDayRange(startDateStr)
  const { end: rangeEnd } = getBeijingDayRange(endDateStr)

  const [
    feedingRecords,
    healthRecords,
    allWeightRecords,
    allHeightRecords,
    vaccineRecords,
    toothEruptionRecords,
    medicationRecords,
    memoRecords,
  ] = await Promise.all([
    prisma.feedingRecord.findMany({
      where: {
        babyId,
        startTime: {
          gte: rangeStart,
          lte: rangeEnd,
        },
      },
      orderBy: { startTime: 'asc' },
    }),
    prisma.healthRecord.findMany({
      where: {
        babyId,
        OR: buildSleepAwareOrClause(rangeStart, rangeEnd, SLEEP_QUERY_PADDING_MS),
      },
      orderBy: { recordedAt: 'asc' },
    }),
    includeHistory
      ? prisma.healthRecord.findMany({
          where: {
            babyId,
            type: 'WEIGHT',
            weight: { not: null },
          },
          orderBy: { recordedAt: 'asc' },
          select: { weight: true, recordedAt: true },
        })
      : Promise.resolve([]),
    includeHistory
      ? prisma.healthRecord.findMany({
          where: {
            babyId,
            type: 'HEIGHT',
            height: { not: null },
          },
          orderBy: { recordedAt: 'asc' },
          select: { height: true, recordedAt: true },
        })
      : Promise.resolve([]),
    includeHistory
      ? prisma.healthRecord.findMany({
          where: {
            babyId,
            type: 'VACCINE',
            vaccineName: { not: null },
          },
          orderBy: { recordedAt: 'desc' },
          select: {
            id: true,
            vaccineName: true,
            vaccineManufacturer: true,
            recordedAt: true,
            notes: true,
            vaccineDoseNumber: true,
            vaccineTotalDoses: true,
          },
        })
      : Promise.resolve([]),
    includeHistory
      ? prisma.healthRecord.findMany({
          where: {
            babyId,
            type: 'TOOTH_ERUPTION',
          },
          orderBy: [{ recordedAt: 'asc' }, { createdAt: 'asc' }],
          select: {
            id: true,
            recordedAt: true,
            createdAt: true,
            notes: true,
            toothEruptions: { select: { toothCode: true } },
          },
        })
      : Promise.resolve([]),
    prisma.healthRecord.findMany({
      where: {
        babyId,
        type: 'MEDICATION',
        medicationName: { not: null },
        recordedAt: {
          gte: rangeStart,
          lte: rangeEnd,
        },
      },
      orderBy: { recordedAt: 'desc' },
      select: {
        id: true,
        medicationName: true,
        medicationDose: true,
        recordedAt: true,
        notes: true,
      },
    }),
    includeHistory
      ? prisma.memo.findMany({
          where: { babyId },
          orderBy: { scheduledAt: 'desc' },
          select: {
            id: true,
            title: true,
            content: true,
            scheduledAt: true,
            completed: true,
            completedAt: true,
          },
        })
      : Promise.resolve([]),
  ])

  const aggregated = buildStatsRangeAggregation(feedingRecords, healthRecords, {
    startDateStr,
    endDateStr,
    todayStr,
  })

  const report: BabyStatsReport = {
    baby: {
      id: baby.id,
      name: baby.name,
      birthDate: baby.birthDate.toISOString(),
      gender: baby.gender,
      createdAt: baby.createdAt.toISOString(),
      updatedAt: baby.updatedAt.toISOString(),
      createdBy: baby.createdBy,
    },
    todayStats: aggregated.todayStats,
    lastDays: aggregated.lastDays,
    totalStats: aggregated.totalStats,
    medicationRecords: medicationRecords.flatMap((record) => {
      if (!record.medicationName) return []
      return {
        id: record.id,
        medicationName: record.medicationName,
        medicationDose: record.medicationDose,
        date: getBeijingDateStr(record.recordedAt),
        recordedAt: record.recordedAt.toISOString(),
        notes: record.notes,
      }
    }),
    feedingIntervals: aggregated.feedingIntervals,
    feedingHeatmap: aggregated.feedingHeatmap,
    babyBirthDate: baby.birthDate ? getBeijingDateStr(baby.birthDate) : null,
    babyGender: baby.gender || null,
    nightSleepTrend: aggregated.nightSleepTrend,
    sleepCycleTrend: aggregated.sleepCycleTrend,
  }

  if (includeHistory) {
    report.weightTrend = allWeightRecords.flatMap((record) => {
      if (record.weight == null) return []
      return {
        date: getBeijingDateStr(record.recordedAt),
        recordedAt: record.recordedAt.toISOString(),
        weight: record.weight,
      }
    })
    report.heightTrend = allHeightRecords.flatMap((record) => {
      if (record.height == null) return []
      return {
        date: getBeijingDateStr(record.recordedAt),
        recordedAt: record.recordedAt.toISOString(),
        height: record.height,
      }
    })
    report.vaccineRecords = vaccineRecords.flatMap((record) => {
      if (!record.vaccineName) return []
      return {
        id: record.id,
        vaccineName: record.vaccineName,
        vaccineManufacturer: record.vaccineManufacturer,
        date: getBeijingDateStr(record.recordedAt),
        recordedAt: record.recordedAt.toISOString(),
        notes: record.notes,
        vaccineDoseNumber: record.vaccineDoseNumber,
        vaccineTotalDoses: record.vaccineTotalDoses,
      }
    })
    report.toothEruptionRecords = toothEruptionRecords.map((record) => ({
      id: record.id,
      date: getBeijingDateStr(record.recordedAt),
      recordedAt: record.recordedAt.toISOString(),
      createdAt: record.createdAt.toISOString(),
      notes: record.notes,
      toothEruptions: record.toothEruptions,
    }))
    report.memoRecords = memoRecords.map((record) => ({
      id: record.id,
      title: record.title,
      content: record.content,
      scheduledAt: record.scheduledAt.toISOString(),
      completed: record.completed,
      completedAt: record.completedAt ? record.completedAt.toISOString() : null,
    }))
  }

  return report
}
