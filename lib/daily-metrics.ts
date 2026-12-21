/**
 * 统一领域聚合层（纯函数，前后端、SSR、RSS 与单测共用）。
 *
 * 所有日汇总与多日统计指标在此唯一定义，保证首页、时间轴、统计页、
 * HTTP API、RSS 订阅与 Agent Skill 消费同一套原始数据时产出完全一致的口径。
 */

import {
  enumerateBeijingDates,
  getBeijingDateStr,
  getBeijingHour,
} from './beijing-date.ts'
import {
  buildSleepTrend,
  calculateMergedDaySleep,
  findActiveOngoingSleep,
  type ActiveOngoingSleep,
  type NightSleepEntry,
  type SleepCycleDay,
  type SleepRecordLike,
} from './sleep-trend.ts'

export interface FeedingMetricRecord {
  type: string
  startTime: Date | string
  leftBreastDuration?: number | null
  rightBreastDuration?: number | null
  breastMilkAmount?: number | null
  formulaAmount?: number | null
  solidFoodName?: string | null
  solidFoodAmount?: string | null
  adGiven?: boolean | null
}

export interface HealthMetricRecord {
  id: string
  type: string
  recordedAt: Date | string
  weight?: number | null
  height?: number | null
  temperature?: number | null
  diaperType?: string | null
  diaperStatus?: string | null
  adGiven?: boolean | null
  vitaminDGiven?: boolean | null
  sleepStartTime?: Date | string | null
  sleepEndTime?: Date | string | null
  sleepQuality?: string | null
  notes?: string | null
}

export interface DailyStatsRow {
  date: string
  breastFeedingCount: number
  totalBreastDuration: number
  leftBreastDuration: number
  rightBreastDuration: number
  breastBottleCount: number
  totalBreastMilkAmount: number
  formulaCount: number
  totalFormulaAmount: number
  solidFoodCount: number
  adGiven: boolean
  vitaminDGiven: boolean
  peeCount: number
  poopCount: number
  nightFeedingCount: number
  sleepDurationMinutes: number
  sleepCount: number
  daytimeSleepMinutes: number
  nightSleepMinutes: number
  nightSleepBeforeMidnightMinutes: number
  nightSleepAfterMidnightMinutes: number
  weight?: number
  height?: number
  temperature?: number
}

export interface DayMetricsSummary {
  date: string
  breastFeedingCount: number
  totalBreastDuration: number
  leftBreastDuration: number
  rightBreastDuration: number
  breastBottleCount: number
  totalBreastMilkAmount: number
  formulaCount: number
  totalFormulaAmount: number
  solidFoodCount: number
  nightFeedingCount: number
  adGiven: boolean
  vitaminDGiven: boolean
  diaperCount: number
  peeCount: number
  poopCount: number
  mixedDiaperCount: number
  weight?: number
  height?: number
  temperature?: number
  /** 自然日 00:00 切分口径（供 /api/stats/day 基础字段与 lastDays 兼容使用） */
  naturalDaySleep: {
    totalMinutes: number
    count: number
  }
  /** 醒来日口径（昨夜整晚夜睡 + 当天白天小睡，与首页/统计页一致） */
  sleepCycle: SleepCycleDay | null
  /** 对应当天的入睡夜完整记录（或今晚进行中夜睡） */
  nightSleep: NightSleepEntry | null
  /** 当前真正仍在进行中的睡眠（已过滤 >24h 及被已完成睡眠覆盖的幽灵记录） */
  activeOngoingSleep: ActiveOngoingSleep | null
  /** 当天最近一次奶类喂养（亲喂/瓶喂母乳/奶粉）的时间 ISO */
  lastMilkFeedingTime: string | null
}

export function breastMilkCount(day: Pick<DayMetricsSummary, 'breastFeedingCount' | 'breastBottleCount'>) {
  return day.breastFeedingCount + day.breastBottleCount
}

export interface StatsRangeTotals {
  totalFeedings: number
  totalFormulaAmount: number
  totalBreastDuration: number
  totalBreastMilkAmount: number
}

export interface StatsRangeAggregation {
  todayStats: DailyStatsRow
  lastDays: DailyStatsRow[]
  totalStats: StatsRangeTotals
  feedingIntervals: number[]
  feedingHeatmap: { date: string; hour: number; count: number }[]
  nightSleepTrend: NightSleepEntry[]
  sleepCycleTrend: SleepCycleDay[]
}

const MILK_FEEDING_TYPES = new Set(['BREAST_MILK', 'BREAST_MILK_BOTTLE', 'FORMULA'])

function toMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime()
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/** 是否为奶类喂养（亲喂 / 瓶喂母乳 / 配方奶，不含辅食） */
export function isMilkFeedingType(type: string): boolean {
  return MILK_FEEDING_TYPES.has(type)
}

export function lastMilkFeedingTime(records: readonly FeedingMetricRecord[], date: string): string | null {
  let latest = -Infinity
  for (const record of records) {
    if (!isMilkFeedingType(record.type) || getBeijingDateStr(record.startTime) !== date) continue
    const timestamp = toMs(record.startTime)
    if (timestamp > latest) latest = timestamp
  }
  return Number.isFinite(latest) ? new Date(latest).toISOString() : null
}

/** 统一夜奶判定：北京时间 22:00–06:00 的奶类喂养（不含辅食） */
export function isNightMilkFeeding(record: Pick<FeedingMetricRecord, 'type' | 'startTime'>): boolean {
  if (!isMilkFeedingType(record.type)) return false
  const hour = getBeijingHour(record.startTime)
  return hour >= 22 || hour < 6
}

/** 将健康记录提取为 lib/sleep-trend.ts 所需的标准睡眠输入 */
export function toSleepRecordLikes(records: readonly HealthMetricRecord[]): SleepRecordLike[] {
  const result: SleepRecordLike[] = []
  for (const record of records) {
    if (record.type !== 'SLEEP' || !record.sleepStartTime) continue
    result.push({
      id: record.id,
      startTime: record.sleepStartTime,
      endTime: record.sleepEndTime ?? null,
      quality: record.sleepQuality ?? null,
      notes: record.notes ?? null,
    })
  }
  return result
}

export function createEmptyDailyStatsRow(date: string): DailyStatsRow {
  return {
    date,
    breastFeedingCount: 0,
    totalBreastDuration: 0,
    leftBreastDuration: 0,
    rightBreastDuration: 0,
    breastBottleCount: 0,
    totalBreastMilkAmount: 0,
    formulaCount: 0,
    totalFormulaAmount: 0,
    solidFoodCount: 0,
    adGiven: false,
    vitaminDGiven: false,
    peeCount: 0,
    poopCount: 0,
    nightFeedingCount: 0,
    sleepDurationMinutes: 0,
    sleepCount: 0,
    daytimeSleepMinutes: 0,
    nightSleepMinutes: 0,
    nightSleepBeforeMidnightMinutes: 0,
    nightSleepAfterMidnightMinutes: 0,
    weight: undefined,
    height: undefined,
    temperature: undefined,
  }
}

interface DayMeasurementTracker {
  weightAt: number
  heightAt: number
  temperatureAt: number
}

function applyFeedingToRow(row: DailyStatsRow, record: FeedingMetricRecord): void {
  const leftDur = record.leftBreastDuration || 0
  const rightDur = record.rightBreastDuration || 0

  if (record.type === 'BREAST_MILK') {
    row.breastFeedingCount += 1
    row.totalBreastDuration += leftDur + rightDur
    row.leftBreastDuration += leftDur
    row.rightBreastDuration += rightDur
  } else if (record.type === 'BREAST_MILK_BOTTLE') {
    row.breastBottleCount += 1
    row.totalBreastMilkAmount += record.breastMilkAmount || 0
  } else if (record.type === 'FORMULA') {
    row.formulaCount += 1
    row.totalFormulaAmount += record.formulaAmount || 0
  } else if (record.type === 'SOLID_FOOD') {
    row.solidFoodCount += 1
  }

  // 兼容历史遗留的 FeedingRecord.adGiven，与 RSS 保持一致
  if (record.adGiven === true) {
    row.adGiven = true
  }

  if (isNightMilkFeeding(record)) {
    row.nightFeedingCount += 1
  }
}

function applyHealthToRow(
  row: DailyStatsRow,
  record: HealthMetricRecord,
  tracker: DayMeasurementTracker,
): { diaperAdded: boolean; mixedAdded: boolean } {
  const recordedMs = toMs(record.recordedAt)
  let diaperAdded = false
  let mixedAdded = false

  if (record.type === 'WEIGHT' && isPositiveNumber(record.weight)) {
    if (recordedMs >= tracker.weightAt) {
      tracker.weightAt = recordedMs
      row.weight = record.weight
    }
  } else if (record.type === 'HEIGHT' && isPositiveNumber(record.height)) {
    if (recordedMs >= tracker.heightAt) {
      tracker.heightAt = recordedMs
      row.height = record.height
    }
  } else if (record.type === 'TEMPERATURE' && isPositiveNumber(record.temperature)) {
    if (recordedMs >= tracker.temperatureAt) {
      tracker.temperatureAt = recordedMs
      row.temperature = record.temperature
    }
  } else if (record.type === 'AD_VITAMIN') {
    if (record.adGiven === true) {
      row.adGiven = true
    }
    if (record.vitaminDGiven === true) {
      row.vitaminDGiven = true
    }
  } else if (record.type === 'DIAPER') {
    diaperAdded = true
    if (record.diaperType === 'PEE' || record.diaperType === 'BOTH') {
      row.peeCount += 1
    }
    if (record.diaperType === 'POOP' || record.diaperType === 'BOTH') {
      row.poopCount += 1
    }
    if (record.diaperType === 'BOTH') {
      mixedAdded = true
    }
  }

  return { diaperAdded, mixedAdded }
}

/**
 * 单日完整指标汇总（严格按北京自然日 dateStr 裁剪喂养与非睡眠健康记录，
 * 睡眠统一交给 lib/sleep-trend.ts 计算，确保前后端与 API 完全同口径）。
 */
export function summarizeDayMetrics(
  feedingRecords: readonly FeedingMetricRecord[],
  healthRecords: readonly HealthMetricRecord[],
  dateStr: string,
  options: {
    nowMs?: number
    sleepSourceRecords?: readonly HealthMetricRecord[]
  } = {},
): DayMetricsSummary {
  const row = createEmptyDailyStatsRow(dateStr)
  const tracker: DayMeasurementTracker = {
    weightAt: -Infinity,
    heightAt: -Infinity,
    temperatureAt: -Infinity,
  }

  for (const record of feedingRecords) {
    if (getBeijingDateStr(record.startTime) !== dateStr) continue
    applyFeedingToRow(row, record)
  }

  let diaperCount = 0
  let mixedDiaperCount = 0

  for (const record of healthRecords) {
    if (record.type === 'SLEEP') continue
    if (getBeijingDateStr(record.recordedAt) !== dateStr) continue
    const { diaperAdded, mixedAdded } = applyHealthToRow(row, record, tracker)
    if (diaperAdded) diaperCount += 1
    if (mixedAdded) mixedDiaperCount += 1
  }

  const sleepRecords = toSleepRecordLikes(options.sleepSourceRecords ?? healthRecords)
  const naturalDaySleep = calculateMergedDaySleep(sleepRecords, dateStr)
  const sleepTrend = buildSleepTrend(sleepRecords, {
    startDate: dateStr,
    endDate: dateStr,
    nowMs: options.nowMs,
  })
  const sleepCycle = sleepTrend.cycles.find((item) => item.date === dateStr) ?? null
  const nightSleep = sleepCycle?.nightDate
    ? (sleepTrend.nights.find((entry) => entry.nightDate === sleepCycle.nightDate) ?? null)
    : (sleepTrend.nights.find((entry) => entry.nightDate === dateStr && entry.isOngoing) ?? null)
  const activeOngoingSleep = findActiveOngoingSleep(sleepRecords, options.nowMs)

  return {
    date: dateStr,
    breastFeedingCount: row.breastFeedingCount,
    totalBreastDuration: row.totalBreastDuration,
    leftBreastDuration: row.leftBreastDuration,
    rightBreastDuration: row.rightBreastDuration,
    breastBottleCount: row.breastBottleCount,
    totalBreastMilkAmount: row.totalBreastMilkAmount,
    formulaCount: row.formulaCount,
    totalFormulaAmount: row.totalFormulaAmount,
    solidFoodCount: row.solidFoodCount,
    nightFeedingCount: row.nightFeedingCount,
    adGiven: row.adGiven,
    vitaminDGiven: row.vitaminDGiven,
    diaperCount,
    peeCount: row.peeCount,
    poopCount: row.poopCount,
    mixedDiaperCount,
    weight: row.weight,
    height: row.height,
    temperature: row.temperature,
    naturalDaySleep,
    sleepCycle,
    nightSleep,
    activeOngoingSleep,
    lastMilkFeedingTime: lastMilkFeedingTime(feedingRecords, dateStr),
  }
}

/**
 * 多日区间聚合（供 /api/stats 与 lib/server-stats.ts 共用，彻底消除双份实现漂移）。
 */
export function buildStatsRangeAggregation(
  feedingRecords: readonly FeedingMetricRecord[],
  healthRecords: readonly HealthMetricRecord[],
  options: {
    startDateStr: string
    endDateStr: string
    todayStr: string
    nowMs?: number
  },
): StatsRangeAggregation {
  const { startDateStr, endDateStr, todayStr, nowMs } = options
  const dates = enumerateBeijingDates(startDateStr, endDateStr)
  const statsMap = new Map<string, DailyStatsRow>()
  const trackers = new Map<string, DayMeasurementTracker>()

  for (const date of dates) {
    statsMap.set(date, createEmptyDailyStatsRow(date))
    trackers.set(date, { weightAt: -Infinity, heightAt: -Infinity, temperatureAt: -Infinity })
  }

  const sortedFeedings = [...feedingRecords].sort((a, b) => toMs(a.startTime) - toMs(b.startTime))
  const rangeFeedings: FeedingMetricRecord[] = []
  const heatmapMap = new Map<string, number>()

  for (const record of sortedFeedings) {
    const date = getBeijingDateStr(record.startTime)
    const dayStats = statsMap.get(date)
    if (!dayStats) continue

    rangeFeedings.push(record)
    applyFeedingToRow(dayStats, record)

    const hour = getBeijingHour(record.startTime)
    const key = `${date}|${hour}`
    heatmapMap.set(key, (heatmapMap.get(key) || 0) + 1)
  }

  const feedingIntervals: number[] = []
  for (let i = 1; i < rangeFeedings.length; i += 1) {
    const prev = toMs(rangeFeedings[i - 1].startTime)
    const curr = toMs(rangeFeedings[i].startTime)
    const intervalMinutes = Math.round((curr - prev) / (60 * 1000))
    if (intervalMinutes > 0 && intervalMinutes < 720) {
      feedingIntervals.push(intervalMinutes)
    }
  }

  for (const record of healthRecords) {
    if (record.type === 'SLEEP') continue
    const date = getBeijingDateStr(record.recordedAt)
    const dayStats = statsMap.get(date)
    const tracker = trackers.get(date)
    if (!dayStats || !tracker) continue
    applyHealthToRow(dayStats, record, tracker)
  }

  const sleepTrend = buildSleepTrend(toSleepRecordLikes(healthRecords), {
    startDate: startDateStr,
    endDate: endDateStr,
    nowMs,
  })

  for (const parts of sleepTrend.days) {
    const targetStats = statsMap.get(parts.date)
    if (!targetStats) continue
    targetStats.sleepDurationMinutes = parts.totalMinutes
    targetStats.sleepCount = parts.segments
    targetStats.daytimeSleepMinutes = parts.daytimeMinutes
    targetStats.nightSleepMinutes = parts.nightMinutes
    targetStats.nightSleepBeforeMidnightMinutes = parts.nightBeforeMidnightMinutes
    targetStats.nightSleepAfterMidnightMinutes = parts.nightAfterMidnightMinutes
  }

  const lastDays = Array.from(statsMap.values())
  const todayStats =
    statsMap.get(todayStr) ??
    lastDays[lastDays.length - 1] ??
    createEmptyDailyStatsRow(endDateStr)

  const totalStats: StatsRangeTotals = {
    totalFeedings: rangeFeedings.length,
    totalFormulaAmount: rangeFeedings
      .filter((r) => r.type === 'FORMULA')
      .reduce((sum, r) => sum + (r.formulaAmount || 0), 0),
    totalBreastDuration: rangeFeedings
      .filter((r) => r.type === 'BREAST_MILK')
      .reduce((sum, r) => sum + (r.leftBreastDuration || 0) + (r.rightBreastDuration || 0), 0),
    totalBreastMilkAmount: rangeFeedings
      .filter((r) => r.type === 'BREAST_MILK_BOTTLE')
      .reduce((sum, r) => sum + (r.breastMilkAmount || 0), 0),
  }

  const feedingHeatmap = Array.from(heatmapMap.entries()).map(([key, count]) => {
    const [date, hourStr] = key.split('|')
    return { date, hour: Number(hourStr), count }
  })

  return {
    todayStats,
    lastDays,
    totalStats,
    feedingIntervals,
    feedingHeatmap,
    nightSleepTrend: sleepTrend.nights,
    sleepCycleTrend: sleepTrend.cycles,
  }
}
