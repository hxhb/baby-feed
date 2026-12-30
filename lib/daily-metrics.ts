/**
 * 统一领域聚合层（纯函数，前后端、SSR、RSS 与单测共用）。
 *
 * 所有日汇总与多日统计指标在此唯一定义，保证首页、时间轴、统计页、
 * HTTP API、RSS 订阅与 Agent Skill 消费同一套原始数据时产出完全一致的口径。
 */

import {
  DAY_MS,
  enumerateBeijingDates,
  getBeijingDateStr,
  getBeijingHour,
  shiftBeijingDate,
} from './beijing-date.ts'
import {
  buildSleepTrend,
  calculateMergedDaySleep,
  findActiveOngoingSleep,
  summarizeSleepCycleDays,
  summarizeSleepCoverage,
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
  measuredBottleCount: number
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
  bottleCount: number
  measuredBottleCount: number
  milkMl: number | null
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
  summary: ReturnType<typeof summarizeVisitMetrics>
  todayStats: DailyStatsRow
  lastDays: DailyStatsRow[]
  totalStats: StatsRangeTotals
  feedingIntervals: number[]
  feedingHeatmap: { date: string; hour: number; count: number }[]
  nightSleepTrend: NightSleepEntry[]
  sleepCycleTrend: SleepCycleDay[]
}

export function summarizeGuideMetrics(report: Pick<StatsRangeAggregation, 'lastDays' | 'sleepCycleTrend'>) {
  const sleep = summarizeSleepCycleDays(report.sleepCycleTrend)
  return {
    adDays: report.lastDays.filter(day => day.adGiven).length,
    vitaminDDays: report.lastDays.filter(day => day.vitaminDGiven).length,
    solidMeals: report.lastDays.reduce((sum, day) => sum + day.solidFoodCount, 0),
    sleepDays: sleep.completedDays,
    sleepMinutes: sleep.completedDays ? sleep.averageTotalMinutes : null,
  }
}

function bottleMetrics(day: DailyStatsRow) {
  const amount = day.totalBreastMilkAmount + day.totalFormulaAmount
  return {
    bottleCount: day.breastBottleCount + day.formulaCount,
    measuredBottleCount: day.measuredBottleCount,
    milkMl: amount > 0 ? amount : null,
  }
}

export function summarizeVisitMetrics(report: Pick<StatsRangeAggregation, 'lastDays' | 'sleepCycleTrend'> & { feedingIntervals?: number[] }) {
  const totals = {
    feedingDays: 0, feedingCount: 0, milkDays: 0, bottleDays: 0, bottleCount: 0,
    measuredBottleCount: 0, nursingDays: 0, solidDays: 0, nightDays: 0, diaperDays: 0,
    peeCount: 0, poopCount: 0, breastBottleCount: 0, formulaCount: 0, leftMinutes: 0, rightMinutes: 0,
    temperatureDays: 0,
  }
  let latestTemperature: { date: string; temperature: number } | null = null
  let milkMl = 0
  let nursingCount = 0
  let nightCount = 0
  for (const day of report.lastDays) {
    const { bottleCount: bottles, milkMl: amount } = bottleMetrics(day)
    const milk = bottles + day.breastFeedingCount
    const feeds = milk + day.solidFoodCount
    if (feeds) totals.feedingDays++
    if (milk) totals.milkDays++
    if (day.breastFeedingCount) totals.nursingDays++
    if (day.solidFoodCount) totals.solidDays++
    if (day.nightFeedingCount) totals.nightDays++
    if (day.peeCount || day.poopCount) totals.diaperDays++
    if (isPositiveNumber(day.temperature)) {
      totals.temperatureDays++
      if (!latestTemperature || day.date > latestTemperature.date) {
        latestTemperature = { date: day.date, temperature: day.temperature }
      }
    }
    if (amount !== null) {
      totals.bottleDays++
      milkMl += amount
    }
    totals.feedingCount += feeds
    totals.bottleCount += bottles
    totals.measuredBottleCount += day.measuredBottleCount ?? 0
    totals.breastBottleCount += day.breastBottleCount
    totals.formulaCount += day.formulaCount
    totals.leftMinutes += day.leftBreastDuration
    totals.rightMinutes += day.rightBreastDuration
    totals.peeCount += day.peeCount
    totals.poopCount += day.poopCount
    nursingCount += day.breastFeedingCount
    nightCount += day.nightFeedingCount
  }
  const intervals = report.feedingIntervals ?? []
  return {
    ...summarizeGuideMetrics(report), ...summarizeSleepCoverage(report.sleepCycleTrend), ...totals,
    latestTemperature,
    averageIntervalMinutes: intervals.length ? Math.round(intervals.reduce((sum, minutes) => sum + minutes, 0) / intervals.length) : null,
    maxIntervalMinutes: intervals.length ? Math.max(...intervals) : null,
    recordedSleepDays: report.sleepCycleTrend.filter(day => day.totalMinutes > 0).length,
    milkMl: totals.bottleDays ? milkMl : null,
    nursingCount: nursingCount || null,
    nightCount: totals.feedingDays ? nightCount : null,
    averageBottleMl: totals.bottleDays ? Math.round(milkMl / totals.bottleDays) : null,
    averageFeedingCount: totals.feedingDays ? Number((totals.feedingCount / totals.feedingDays).toFixed(1)) : null,
    averageNightCount: totals.milkDays ? Number((nightCount / totals.milkDays).toFixed(1)) : null,
  }
}

export function comparisonWindow(endDate: string, today: string) {
  const end = endDate >= today ? shiftBeijingDate(today, -1) : endDate
  return {
    recent: { start: shiftBeijingDate(end, -6), end },
    previous: { start: shiftBeijingDate(end, -13), end: shiftBeijingDate(end, -7) },
  }
}

export function compareRecordWeeks(
  report: Pick<StatsRangeAggregation, 'lastDays' | 'sleepCycleTrend'>,
  window: ReturnType<typeof comparisonWindow>,
) {
  const summarizeWeek = ({ start, end }: { start: string; end: string }) => {
    const inWeek = (day: { date: string }) => day.date >= start && day.date <= end
    return summarizeVisitMetrics({
      lastDays: report.lastDays.filter(inWeek),
      sleepCycleTrend: report.sleepCycleTrend.filter(inWeek),
    })
  }
  const recent = summarizeWeek(window.recent)
  const previous = summarizeWeek(window.previous)
  const compare = (recentDays: number, previousDays: number, current: number | null, prior: number | null) => ({
    recentDays, previousDays,
    change: recentDays >= 4 && previousDays >= 4 && current !== null && prior !== null
      ? Number((current - prior).toFixed(1)) : null,
  })
  return {
    ...window,
    feeding: compare(recent.feedingDays, previous.feedingDays, recent.averageFeedingCount, previous.averageFeedingCount),
    bottle: compare(recent.bottleDays, previous.bottleDays, recent.averageBottleMl, previous.averageBottleMl),
    night: compare(recent.milkDays, previous.milkDays, recent.averageNightCount, previous.averageNightCount),
    sleep: compare(recent.pairedDays, previous.pairedDays, recent.pairedAverageMinutes, previous.pairedAverageMinutes),
  }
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
    measuredBottleCount: 0,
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

export function applyFeedingToRow(row: DailyStatsRow, record: FeedingMetricRecord): void {
  const leftDur = record.leftBreastDuration || 0
  const rightDur = record.rightBreastDuration || 0

  if (record.type === 'BREAST_MILK') {
    row.breastFeedingCount += 1
    row.totalBreastDuration += leftDur + rightDur
    row.leftBreastDuration += leftDur
    row.rightBreastDuration += rightDur
  } else if (record.type === 'BREAST_MILK_BOTTLE') {
    row.breastBottleCount += 1
    if (isPositiveNumber(record.breastMilkAmount)) {
      row.totalBreastMilkAmount += record.breastMilkAmount
      row.measuredBottleCount++
    }
  } else if (record.type === 'FORMULA') {
    row.formulaCount += 1
    if (isPositiveNumber(record.formulaAmount)) {
      row.totalFormulaAmount += record.formulaAmount
      row.measuredBottleCount++
    }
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
    ...bottleMetrics(row),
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
    totalFormulaAmount: lastDays.reduce((sum, day) => sum + day.totalFormulaAmount, 0),
    totalBreastDuration: lastDays.reduce((sum, day) => sum + day.totalBreastDuration, 0),
    totalBreastMilkAmount: lastDays.reduce((sum, day) => sum + day.totalBreastMilkAmount, 0),
  }

  const feedingHeatmap = Array.from(heatmapMap.entries()).map(([key, count]) => {
    const [date, hourStr] = key.split('|')
    return { date, hour: Number(hourStr), count }
  })

  return {
    summary: summarizeVisitMetrics({ lastDays, sleepCycleTrend: sleepTrend.cycles, feedingIntervals }),
    todayStats,
    lastDays,
    totalStats,
    feedingIntervals,
    feedingHeatmap,
    nightSleepTrend: sleepTrend.nights,
    sleepCycleTrend: sleepTrend.cycles,
  }
}

export interface BmiTrendPoint {
  timestamp: number
  date: string
  bmi: number
  weight: number
  height: number
}

/**
 * 计算体重/身高配对 BMI 趋势（按 ±3 天窗口匹配最新有效身高记录）。
 * 与 Stats 页和任何未来的生长摘要共用同一计算规则。
 */
export function buildBmiTrend(
  weightRecords: ReadonlyArray<{ recordedAt: Date | string; weight: number }>,
  heightRecords: ReadonlyArray<{ recordedAt: Date | string; height: number }>,
  maxGapDays = 3,
): BmiTrendPoint[] {
  const maxGapMs = maxGapDays * DAY_MS
  const sortedHeights = heightRecords
    .map((h) => ({ timestamp: toMs(h.recordedAt), height: h.height }))
    .filter((h) => Number.isFinite(h.timestamp) && isPositiveNumber(h.height))
    .sort((a, b) => a.timestamp - b.timestamp)

  if (sortedHeights.length === 0) return []

  const results: BmiTrendPoint[] = []
  for (const w of weightRecords) {
    const wTimestamp = toMs(w.recordedAt)
    if (!Number.isFinite(wTimestamp) || !isPositiveNumber(w.weight)) continue

    let bestHeight: number | null = null
    let bestDiff = Infinity
    let bestTimestamp = -Infinity
    for (const h of sortedHeights) {
      const diff = Math.abs(h.timestamp - wTimestamp)
      if (diff <= maxGapMs && (diff < bestDiff || (diff === bestDiff && h.timestamp > bestTimestamp))) {
        bestDiff = diff
        bestTimestamp = h.timestamp
        bestHeight = h.height
      }
    }
    if (bestHeight !== null) {
      const heightM = bestHeight / 100
      results.push({
        timestamp: wTimestamp,
        date: getBeijingDateStr(wTimestamp),
        bmi: Number((w.weight / (heightM * heightM)).toFixed(1)),
        weight: w.weight,
        height: bestHeight,
      })
    }
  }
  return results
}
