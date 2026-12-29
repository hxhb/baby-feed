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
  compareRecordWeeks,
  comparisonWindow,
  type StatsRangeAggregation,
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
  summary: StatsRangeAggregation['summary']
  comparison: ReturnType<typeof compareRecordWeeks>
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
    updatedAt: string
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
    updatedAt: string
    title: string
    content: string | null
    scheduledAt: string
    completed: boolean
    completedAt: string | null
    linkedGrowthCount?: number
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

export async function getGrowthMeasurementHistory(
  babyId: string,
  field: 'weight' | 'height' | 'headCircumference',
  options?: { asOf?: Date; limit?: number; order?: 'asc' | 'desc' },
) {
  const type = field === 'weight' ? 'WEIGHT' : field === 'height' ? 'HEIGHT' : 'CUSTOM'
  const rows = await prisma.healthRecord.findMany({
    where: {
      babyId,
      type,
      [field]: { gt: 0 },
      ...(options?.asOf ? { recordedAt: { lte: options.asOf } } : {}),
    },
    select: { weight: true, height: true, headCircumference: true, recordedAt: true },
    orderBy: [{ recordedAt: options?.order ?? 'asc' }, { id: options?.order ?? 'asc' }],
    ...(options?.limit ? { take: options.limit } : {}),
  })
  return rows.flatMap((row) => {
    const value = row[field]
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return []
    return [{
      date: getBeijingDateStr(row.recordedAt),
      recordedAt: row.recordedAt,
      value,
    }]
  })
}

export async function getLatestGrowthMeasurement(
  babyId: string,
  field: 'weight' | 'height' | 'headCircumference',
  asOf?: Date,
) {
  const [latest] = await getGrowthMeasurementHistory(babyId, field, { asOf, limit: 1, order: 'desc' })
  return latest ?? null
}

export async function getBabyStatsReport(
  babyId: string,
  options: {
    startDateStr: string
    endDateStr: string
    todayStr: string
    includeHistory?: true
    now?: Date
  },
): Promise<FullBabyStatsReport | null>
export async function getBabyStatsReport(
  babyId: string,
  options: {
    startDateStr: string
    endDateStr: string
    todayStr: string
    includeHistory: boolean
    now?: Date
  },
): Promise<BabyStatsReport | null>
export async function getBabyStatsReport(
  babyId: string,
  options: {
    startDateStr: string
    endDateStr: string
    todayStr: string
    includeHistory?: boolean
    now?: Date
  },
): Promise<BabyStatsReport | null> {
  const { startDateStr, endDateStr, todayStr, includeHistory = true, now } = options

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

  const window = comparisonWindow(endDateStr, todayStr)
  const queryStart = window.previous.start < startDateStr ? window.previous.start : startDateStr
  const { start: rangeStart } = getBeijingDayRange(queryStart)
  const { start: selectedStart } = getBeijingDayRange(startDateStr)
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
      ? getGrowthMeasurementHistory(babyId, 'weight', { asOf: now, order: 'asc' })
      : Promise.resolve([]),
    includeHistory
      ? getGrowthMeasurementHistory(babyId, 'height', { asOf: now, order: 'asc' })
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
            updatedAt: true,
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
          gte: selectedStart,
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
            updatedAt: true,
            _count: { select: { growthLinks: true } },
          },
        })
      : Promise.resolve([]),
  ])

  const nowMs = now?.getTime() ?? Date.now()
  const aggregated = buildStatsRangeAggregation(feedingRecords, healthRecords, {
    startDateStr, nowMs,
    endDateStr,
    todayStr,
  })
  const comparisonSource = queryStart === startDateStr ? aggregated : buildStatsRangeAggregation(
    feedingRecords, healthRecords, { startDateStr: queryStart, endDateStr: window.recent.end, todayStr, nowMs },
  )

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
    summary: aggregated.summary,
    comparison: compareRecordWeeks(comparisonSource, window),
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
    report.weightTrend = allWeightRecords.map((record) => ({
      date: record.date,
      recordedAt: record.recordedAt.toISOString(),
      weight: record.value,
    }))
    report.heightTrend = allHeightRecords.map((record) => ({
      date: record.date,
      recordedAt: record.recordedAt.toISOString(),
      height: record.value,
    }))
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
      updatedAt: record.updatedAt.toISOString(),
      notes: record.notes,
      toothEruptions: record.toothEruptions,
    }))
    report.memoRecords = memoRecords.map((record) => ({
      updatedAt: record.updatedAt.toISOString(),
      id: record.id,
      title: record.title,
      content: record.content,
      scheduledAt: record.scheduledAt.toISOString(),
      completed: record.completed,
      completedAt: record.completedAt ? record.completedAt.toISOString() : null,
      linkedGrowthCount: record._count.growthLinks,
    }))
  }

  return report
}
