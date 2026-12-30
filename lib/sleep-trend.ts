import { formatDurationChinese } from './time.ts'
import {
  getBeijingDateStartMs,
  getBeijingDateStr,
  getBeijingMinuteOfDay,
  shiftBeijingDate,
} from './beijing-date.ts'

/**
 * 夜睡趋势的纯数据整理层。
 *
 * 自然日统计会把跨午夜的睡眠在 00:00 硬切开，看不出「这一晚到底几点睡、几点醒、
 * 跨了两天各占多久」。这里按入睡夜晚聚合完整夜睡，同时保留自然日拆解，
 * 保证「白天小睡 + 夜间睡眠 = 自然日总睡眠」始终可对账。
 */

const MINUTE_MS = 60 * 1000
const DAY_MINUTES = 24 * 60

/** 夜晚锚点：归属日 18:00。夜睡偏移量都相对这个时刻计算，避免跨午夜求均值落到 12:00。 */
export const NIGHT_ANCHOR_MINUTE = 18 * 60
/** 00:00 相对锚点的偏移（6 小时）。 */
export const MIDNIGHT_OFFSET_MINUTES = 6 * 60

const MORNING_CUTOFF_MINUTE = 6 * 60
/** 清晨回笼觉判定窗口：06:00–07:00 之间开始、距当晚醒来不超过 90 分钟。 */
const MORNING_NAP_WINDOW_END_MINUTE = 7 * 60
const MORNING_NAP_MAX_GAP_MINUTES = 90
const EVENING_CUTOFF_MINUTE = 19 * 60
const EARLY_NIGHT_END_MINUTE = 21 * 60
const NIGHT_END_MINUTE = 21 * 60 + 30
const LONG_EVENING_NAP_MINUTES = 90

const DEFAULT_WINDOW_END_OFFSET = 16 * 60
const WINDOW_MIN_OFFSET = -6 * 60
const WINDOW_MAX_OFFSET = 18 * 60
const WINDOW_TICK_STEP = 3 * 60
/** 一条睡眠最长 24 小时：无论是未结束还是漏点结束，超过都不可能是真实睡眠。 */
export const MAX_SLEEP_MINUTES = 24 * 60

export function sleepDurationError(startMs: number, endMs: number): string {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return '请填写有效的入睡和醒来时间'
  if (endMs <= startMs) return '醒来时间必须晚于入睡时间'
  if (endMs - startMs > MAX_SLEEP_MINUTES * MINUTE_MS) return '单次睡眠不能超过 24 小时，请核对起止日期'
  return ''
}
/** 补录已完成睡眠时，向前匹配同一觉未结束记录的起睡容差（60 分钟）。 */
const OPEN_SLEEP_RECONCILE_TOLERANCE_MS = 60 * 60 * 1000
/** 重复点击「开始睡眠」时的幂等去重窗口（30 分钟）。 */
const OPEN_SLEEP_DUPLICATE_WINDOW_MS = 30 * 60 * 1000

export type SleepKind = 'night' | 'daytime'

export interface SleepRecordLike {
  id: string
  startTime: string | Date
  endTime: string | Date | null
  quality?: string | null
  notes?: string | null
}

export interface SleepClassification {
  kind: SleepKind
  /** 夜睡归属的夜晚日期（入睡当晚）；白天小睡时为记录起始日期。 */
  nightDate: string
}

export interface SleepDaySplit {
  date: string
  minutes: number
}

export interface SleepDayParts {
  date: string
  daytimeMinutes: number
  nightBeforeMidnightMinutes: number
  nightAfterMidnightMinutes: number
  nightMinutes: number
  totalMinutes: number
  segments: number
}

export interface NightSleepSegment {
  id: string
  startTime: string
  endTime: string | null
  durationMinutes: number
  beforeMidnightMinutes: number
  afterMidnightMinutes: number
  crossesMidnight: boolean
  quality: string | null
  notes: string | null
}

export interface NightSleepEntry {
  nightDate: string
  nextDate: string
  bedtime: string
  wakeTime: string | null
  bedtimeOffsetMinutes: number
  wakeOffsetMinutes: number | null
  totalMinutes: number
  beforeMidnightMinutes: number
  afterMidnightMinutes: number
  daySplits: SleepDaySplit[]
  segmentCount: number
  wakeGapMinutes: number
  crossesMidnight: boolean
  isOngoing: boolean
  segments: NightSleepSegment[]
}

export interface NightSleepSummary {
  nightCount: number
  completedCount: number
  averageTotalMinutes: number
  averageBedtime: string | null
  averageWakeTime: string | null
  averageBeforeMidnightMinutes: number
  averageAfterMidnightMinutes: number
  earliestBedtime: string | null
  latestWakeTime: string | null
  hasOngoing: boolean
  totalWakeCount: number
  averageWakeCount: number
  maxWakeCount: number
  longestStretchMinutes: number
  shortestTotalMinutes: number
  longestTotalMinutes: number
  bedtimeSpreadMinutes: number
}

export interface NightSleepWindow {
  startOffsetMinutes: number
  endOffsetMinutes: number
  ticks: number[]
}

export type NightSleepBarPhase = 'before' | 'after'

export interface NightSleepBar {
  segmentId: string
  phase: NightSleepBarPhase
  startOffsetMinutes: number
  endOffsetMinutes: number
}

export interface SleepCycleDay {
  /** 醒来的那一天（YYYY-MM-DD）：昨夜整段夜睡 + 当日白天小睡 */
  date: string
  /** 归属到这一天的夜晚（入睡日）；当天没有夜睡记录时为 null */
  nightDate: string | null
  daytimeMinutes: number
  daytimeCount: number
  nightMinutes: number
  nightSegmentCount: number
  totalMinutes: number
  sleepCount: number
  nightBedtime: string | null
  nightWakeTime: string | null
  nightCrossesMidnight: boolean
  isNightOngoing: boolean
  isDaytimeOngoing?: boolean
  finishedNaps?: { count: number; minutes: number }
  /** 当日尚未完成整晚睡眠（如今天或夜睡进行中），不计入日均避免拉低均值 */
  isIncomplete: boolean
}

export interface SleepCycleSummary {
  activeDays: number
  completedDays: number
  averageTotalMinutes: number
  peakDay: SleepCycleDay | null
  hasIncomplete: boolean
  hasOngoingNight: boolean
}

export interface SleepTrendOptions {
  nowMs?: number
  startDate?: string
  endDate?: string
}

export interface SleepTrendResult {
  days: SleepDayParts[]
  nights: NightSleepEntry[]
  cycles: SleepCycleDay[]
}

function toMs(value: string | Date): number {
  return typeof value === 'string' ? new Date(value).getTime() : value.getTime()
}

function getBeijingDate(ms: number): string {
  return getBeijingDateStr(ms)
}

function dateStartMs(date: string): number {
  return getBeijingDateStartMs(date)
}

export function shiftDate(date: string, days: number): string {
  return shiftBeijingDate(date, days)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function formatSleepClock(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES
  const hours = Math.floor(normalized / 60)
  const minutes = normalized % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/** 夜睡偏移量（相对 18:00 锚点）转成 HH:mm。23:40 → 340，次日 00:20 → 380。 */
export function offsetToClockText(offsetMinutes: number): string {
  return formatSleepClock(NIGHT_ANCHOR_MINUTE + offsetMinutes)
}

export function formatSleepDuration(minutes: number): string {
  return formatDurationChinese(minutes, true)
}

/** M/D，和统计页其它图表的坐标刻度一致。 */
export function formatNightDateLabel(date: string): string {
  const parts = date.split('-')
  if (parts.length < 3) return date
  const month = Number(parts[1])
  const day = Number(parts[2])
  if (!Number.isFinite(month) || !Number.isFinite(day)) return date
  return `${month}/${day}`
}

/**
 * 睡眠分类：跨午夜、凌晨入睡、深夜入睡都归到「入睡当晚」。
 * 傍晚接近 19:00 的短小睡不算夜睡，避免把入睡时间误拉到下午。
 */
export function classifySleepInterval(start: string | Date, end: string | Date): SleepClassification {
  const startMs = toMs(start)
  const endMs = toMs(end)
  const startDate = getBeijingDate(startMs)
  const endDate = getBeijingDate(endMs)
  const startMinute = getBeijingMinuteOfDay(startMs)
  const endMinute = getBeijingMinuteOfDay(endMs)

  if (startDate !== endDate) {
    return { kind: 'night', nightDate: startDate }
  }

  if (startMinute < MORNING_CUTOFF_MINUTE) {
    return { kind: 'night', nightDate: shiftDate(startDate, -1) }
  }

  const durationMinutes = (endMs - startMs) / MINUTE_MS
  const isLateEvening = startMinute >= EVENING_CUTOFF_MINUTE
  const endsLateEnough = endMinute >= NIGHT_END_MINUTE
  const isLongEveningSleep = durationMinutes >= LONG_EVENING_NAP_MINUTES && endMinute >= EARLY_NIGHT_END_MINUTE

  if (isLateEvening && (endsLateEnough || isLongEveningSleep)) {
    return { kind: 'night', nightDate: startDate }
  }

  return { kind: 'daytime', nightDate: startDate }
}

/** 把一段睡眠按北京时间自然日切开。00:00 之后的分钟数归到后一天。 */
export function splitSleepByDay(start: string | Date, end: string | Date): SleepDaySplit[] {
  const startMs = toMs(start)
  const endMs = toMs(end)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return []
  }

  const splits: SleepDaySplit[] = []
  let cursor = startMs
  while (cursor < endMs) {
    const date = getBeijingDate(cursor)
    const dayEnd = dateStartMs(shiftDate(date, 1))
    const segmentEnd = Math.min(endMs, dayEnd)
    const minutes = Math.round((segmentEnd - cursor) / MINUTE_MS)
    if (minutes > 0) {
      splits.push({ date, minutes })
    }
    cursor = segmentEnd
  }

  return splits
}

function nightAnchorMs(nightDate: string): number {
  return dateStartMs(nightDate) + NIGHT_ANCHOR_MINUTE * MINUTE_MS
}

/** 一条睡眠记录的中间表示，便于按墙钟时间合并重叠区间。 */
interface SleepInterval {
  id: string
  startMs: number
  endMs: number
  ongoing: boolean
  quality: string | null
  notes: string | null
}

function toSleepInterval(record: SleepRecordLike, endMs: number, ongoing: boolean): SleepInterval {
  return {
    id: record.id,
    startMs: toMs(record.startTime),
    endMs,
    ongoing,
    quality: record.quality ?? null,
    notes: record.notes ?? null,
  }
}

function intervalMinutes(interval: SleepInterval): number {
  return Math.max(0, Math.round((interval.endMs - interval.startMs) / MINUTE_MS))
}

/**
 * 收集所有合法的「已完成」睡眠区间，用于判定某条未结束记录是否已被后续真实记录覆盖。
 */
function collectCompletedSleepBounds(
  records: readonly SleepRecordLike[],
): Array<{ startMs: number; endMs: number }> {
  const completed: Array<{ startMs: number; endMs: number }> = []
  records.forEach((record) => {
    if (!record.startTime || record.endTime == null) return
    const startMs = toMs(record.startTime)
    const endMs = toMs(record.endTime)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return
    if (Math.round((endMs - startMs) / MINUTE_MS) > MAX_SLEEP_MINUTES) return
    completed.push({ startMs, endMs })
  })
  return completed
}

/**
 * 只要宝宝存在任何一条在 `ongoingStartMs` 之后才结束的已完成睡眠记录
 * （例如同一起点已补录结束、重叠的完整夜睡、或次日已经完成了一次白天小睡），
 * 这条未结束记录就是漏关的幽灵记录，不应继续按 nowMs 延展为「进行中」。
 *
 * 注意：严格用 `>` 而非 `>=`，因此夜醒前半段 `20:30→01:30` 不会误伤后半段进行中的 `01:30→null` 或 `02:00→null`。
 */
function isOngoingSupersededByCompleted(
  ongoingStartMs: number,
  completedBounds: readonly { startMs: number; endMs: number }[],
  nowMs: number,
): boolean {
  return completedBounds.some(
    (completed) => completed.startMs <= nowMs && completed.endMs > ongoingStartMs,
  )
}

export interface ActiveOngoingSleep {
  id: string
  startTime: string
}

/**
 * 从一组睡眠记录中找出当前真正仍在进行中的睡眠（最近 24 小时内且未被已完成睡眠覆盖）。
 * 供首页状态条、全局计时器同步与防重复创建共用。
 */
export function findActiveOngoingSleep(
  records: readonly SleepRecordLike[],
  nowMs = Date.now(),
): ActiveOngoingSleep | null {
  const completedBounds = collectCompletedSleepBounds(records)
  let latest: { id: string; startMs: number } | null = null

  records.forEach((record) => {
    if (!record.startTime || record.endTime != null) return
    const startMs = toMs(record.startTime)
    if (!Number.isFinite(startMs) || startMs >= nowMs) return
    if (Math.round((nowMs - startMs) / MINUTE_MS) > MAX_SLEEP_MINUTES) return
    if (isOngoingSupersededByCompleted(startMs, completedBounds, nowMs)) return
    if (!latest || startMs > latest.startMs) {
      latest = { id: record.id, startMs }
    }
  })

  if (!latest) return null
  const active = latest as { id: string; startMs: number }
  return {
    id: active.id,
    startTime: new Date(active.startMs).toISOString(),
  }
}

/**
 * 按自然日（北京时间）计算当天已完成的睡眠总时长与段数，重叠记录按墙钟时间取并集，
 * 避免首页、时间轴和单日统计把同一觉重复累加。
 */
export function calculateMergedDaySleep(
  records: readonly SleepRecordLike[],
  dateStr: string,
): { totalMinutes: number; count: number } {
  const dayStartMs = dateStartMs(dateStr)
  const dayEndMs = dateStartMs(shiftDate(dateStr, 1))
  const clipped: SleepInterval[] = []

  records.forEach((record) => {
    if (!record.startTime || record.endTime == null) return
    const startMs = toMs(record.startTime)
    const endMs = toMs(record.endTime)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return
    if (Math.round((endMs - startMs) / MINUTE_MS) > MAX_SLEEP_MINUTES) return

    const segStart = Math.max(startMs, dayStartMs)
    const segEnd = Math.min(endMs, dayEndMs)
    if (segEnd <= segStart) return

    clipped.push({
      id: record.id,
      startMs: segStart,
      endMs: segEnd,
      ongoing: false,
      quality: record.quality ?? null,
      notes: record.notes ?? null,
    })
  })

  const merged = mergeSleepIntervals(clipped)
  const totalMinutes = merged.reduce((sum, interval) => sum + intervalMinutes(interval), 0)
  return {
    totalMinutes,
    count: merged.length,
  }
}

/**
 * 写入睡眠前匹配可闭合/复用的未结束睡眠记录：
 * - 提交已完成睡眠（带 endTime）：匹配入睡时间落在 `[incomingStart - 60min, incomingEnd]` 内的未结束记录，直接闭合更新。
 * - 提交新的进行中睡眠（无 endTime）：匹配入睡时间在 ±30min 内的未结束记录，防止连点重复创建。
 */
export function findReconcilableOpenSleep(
  openRecords: readonly { id: string; startTime: string | Date }[],
  incomingStart: string | Date,
  incomingEnd: string | Date | null,
): string | null {
  const incomingStartMs = toMs(incomingStart)
  if (!Number.isFinite(incomingStartMs)) return null

  const incomingEndMs = incomingEnd == null ? null : toMs(incomingEnd)
  if (incomingEnd != null && (!Number.isFinite(incomingEndMs) || (incomingEndMs as number) <= incomingStartMs)) {
    return null
  }

  let bestId: string | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  let bestStartMs = -Infinity

  openRecords.forEach((record) => {
    const openStartMs = toMs(record.startTime)
    if (!Number.isFinite(openStartMs)) return

    if (incomingEndMs !== null) {
      if (openStartMs < incomingStartMs - OPEN_SLEEP_RECONCILE_TOLERANCE_MS) return
      if (openStartMs > incomingEndMs) return
      if (Math.round((incomingEndMs - openStartMs) / MINUTE_MS) > MAX_SLEEP_MINUTES) return
    } else if (Math.abs(openStartMs - incomingStartMs) > OPEN_SLEEP_DUPLICATE_WINDOW_MS) {
      return
    }

    const distance = Math.abs(openStartMs - incomingStartMs)
    if (distance < bestDistance || (distance === bestDistance && openStartMs > bestStartMs)) {
      bestId = record.id
      bestDistance = distance
      bestStartMs = openStartMs
    }
  })

  return bestId
}

/**
 * 把同一晚（或同一天）的多条记录合并成互不重叠的区间。
 *
 * 重复记录同一觉（连点开始/结束、补录时又建一条）或忘记点结束会让区间互相重叠，
 * 按记录直接求和会把重叠时段算两遍，一小时能睡出 25 小时。这里按墙钟时间取并集：
 * 重叠或首尾相接的区间合并成一段，时长只计一次。
 */
function mergeSleepIntervals(intervals: readonly SleepInterval[]): SleepInterval[] {
  const sorted = [...intervals].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
  const merged: SleepInterval[] = []

  sorted.forEach((interval) => {
    const last = merged[merged.length - 1]
    if (last && interval.startMs <= last.endMs) {
      if (interval.endMs > last.endMs) {
        last.endMs = interval.endMs
        // 结束得更晚的那条才是真正的「最后一次入睡」，用它判断是否仍在睡
        last.ongoing = interval.ongoing
        last.id = interval.id
        last.quality = interval.quality
        last.notes = interval.notes
      }
      return
    }
    merged.push({ ...interval })
  })

  return merged
}

interface ClassifiedSleepInterval extends SleepInterval {
  kind: SleepKind
  nightDate: string
}

/**
 * 把原始记录整理成带分类的睡眠区间。
 *
 * 除了 classifySleepInterval 的固定规则外，这里补一条「清晨回笼觉」：
 * 06:00–07:00 之间开始、且距当晚醒来不超过 90 分钟的续睡仍归入同一晚夜睡，
 * 避免早醒后补的一小觉被算成白天小睡，把相邻两天的数字同时拉偏。
 */
function classifySleepRecords(
  records: readonly SleepRecordLike[],
  nowMs: number,
): ClassifiedSleepInterval[] {
  const completedBounds = collectCompletedSleepBounds(records)
  const intervals: ClassifiedSleepInterval[] = []

  records.forEach((record) => {
    if (!record.startTime) return
    const startMs = toMs(record.startTime)
    if (!Number.isFinite(startMs)) return

    const ongoing = record.endTime == null
    if (ongoing && isOngoingSupersededByCompleted(startMs, completedBounds, nowMs)) return

    const endMsRaw = ongoing ? nowMs : toMs(record.endTime as string | Date)
    if (!Number.isFinite(endMsRaw) || endMsRaw <= startMs) return
    if (Math.round((endMsRaw - startMs) / MINUTE_MS) > MAX_SLEEP_MINUTES) return

    const classification = classifySleepInterval(new Date(startMs), new Date(endMsRaw))
    intervals.push({
      ...toSleepInterval(record, endMsRaw, ongoing),
      kind: classification.kind,
      nightDate: classification.nightDate,
    })
  })

  // 每晚最后一次醒来的时间，用来识别清晨回笼觉。
  const nightWakeMs = new Map<string, number>()
  const rememberWake = (nightDate: string, endMs: number) => {
    const current = nightWakeMs.get(nightDate)
    if (current == null || endMs > current) {
      nightWakeMs.set(nightDate, endMs)
    }
  }
  intervals.forEach((interval) => {
    if (interval.kind !== 'night' || interval.ongoing) return
    rememberWake(interval.nightDate, interval.endMs)
  })

  // 按时间顺序处理：回笼觉本身也会推迟当晚的「最后一次醒来」。
  intervals
    .slice()
    .sort((a, b) => a.startMs - b.startMs)
    .forEach((interval) => {
      if (interval.kind !== 'daytime') return
      const startMinute = getBeijingMinuteOfDay(interval.startMs)
      if (startMinute < MORNING_CUTOFF_MINUTE || startMinute >= MORNING_NAP_WINDOW_END_MINUTE) return

      const previousNightDate = shiftDate(getBeijingDate(interval.startMs), -1)
      const wakeMs = nightWakeMs.get(previousNightDate)
      if (wakeMs == null || interval.startMs < wakeMs) return
      if (interval.startMs - wakeMs > MORNING_NAP_MAX_GAP_MINUTES * MINUTE_MS) return

      interval.kind = 'night'
      interval.nightDate = previousNightDate
      if (!interval.ongoing) {
        rememberWake(previousNightDate, interval.endMs)
      }
    })

  return intervals
}

function buildSegment(interval: SleepInterval, nightDate: string): NightSleepSegment {
  const splits = splitSleepByDay(new Date(interval.startMs), new Date(interval.endMs))
  const beforeMidnight = splits
    .filter((split) => split.date === nightDate)
    .reduce((sum, split) => sum + split.minutes, 0)
  const afterMidnight = splits
    .filter((split) => split.date !== nightDate)
    .reduce((sum, split) => sum + split.minutes, 0)

  return {
    id: interval.id,
    startTime: new Date(interval.startMs).toISOString(),
    endTime: interval.ongoing ? null : new Date(interval.endMs).toISOString(),
    durationMinutes: intervalMinutes(interval),
    beforeMidnightMinutes: beforeMidnight,
    afterMidnightMinutes: afterMidnight,
    crossesMidnight: splits.length > 1,
    quality: interval.quality,
    notes: interval.notes,
  }
}

function buildNightEntry(nightDate: string, intervals: readonly SleepInterval[]): NightSleepEntry {
  const merged = mergeSleepIntervals(intervals)
  const sorted = merged.map((interval) => buildSegment(interval, nightDate))
  const anchor = nightAnchorMs(nightDate)
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const firstStartMs = new Date(first.startTime).getTime()
  const lastEndMs = last.endTime ? new Date(last.endTime).getTime() : null

  const splitTotals = new Map<string, number>()
  let totalMinutes = 0
  let beforeMidnightMinutes = 0
  let afterMidnightMinutes = 0
  let wakeGapMinutes = 0

  sorted.forEach((segment, index) => {
    totalMinutes += segment.durationMinutes
    beforeMidnightMinutes += segment.beforeMidnightMinutes
    afterMidnightMinutes += segment.afterMidnightMinutes

    if (index > 0) {
      const previousEnd = sorted[index - 1].endTime
      if (previousEnd) {
        const segmentStart = new Date(segment.startTime).getTime()
        wakeGapMinutes += Math.max(0, (segmentStart - new Date(previousEnd).getTime()) / MINUTE_MS)
      }
    }
  })

  sorted.forEach((segment) => {
    const segmentStartMs = new Date(segment.startTime).getTime()
    const segmentEndMs = segment.endTime
      ? new Date(segment.endTime).getTime()
      : segmentStartMs + segment.durationMinutes * MINUTE_MS
    splitSleepByDay(new Date(segmentStartMs), new Date(segmentEndMs)).forEach((split) => {
      splitTotals.set(split.date, (splitTotals.get(split.date) ?? 0) + split.minutes)
    })
  })

  return {
    nightDate,
    nextDate: shiftDate(nightDate, 1),
    bedtime: first.startTime,
    wakeTime: lastEndMs === null ? null : new Date(lastEndMs).toISOString(),
    bedtimeOffsetMinutes: Math.round((firstStartMs - anchor) / MINUTE_MS),
    wakeOffsetMinutes: lastEndMs === null ? null : Math.round((lastEndMs - anchor) / MINUTE_MS),
    totalMinutes,
    beforeMidnightMinutes,
    afterMidnightMinutes,
    daySplits: Array.from(splitTotals.entries())
      .map(([date, minutes]) => ({ date, minutes }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    segmentCount: sorted.length,
    wakeGapMinutes: Math.round(wakeGapMinutes),
    crossesMidnight: sorted.some((segment) => segment.crossesMidnight),
    isOngoing: lastEndMs === null,
    segments: sorted,
  }
}

export function buildNightSleepEntries(
  records: readonly SleepRecordLike[],
  options: { nowMs?: number; startDate?: string; endDate?: string } = {},
): NightSleepEntry[] {
  const nowMs = options.nowMs ?? Date.now()
  const grouped = new Map<string, SleepInterval[]>()

  classifySleepRecords(records, nowMs).forEach((interval) => {
    if (interval.kind !== 'night') return
    const bucket = grouped.get(interval.nightDate) ?? []
    bucket.push(interval)
    grouped.set(interval.nightDate, bucket)
  })

  return Array.from(grouped.entries())
    .map(([nightDate, intervals]) => buildNightEntry(nightDate, intervals))
    .filter((entry) => entry.totalMinutes > 0)
    .filter((entry) => {
      if (options.startDate && entry.nextDate < options.startDate) return false
      if (options.endDate && entry.nightDate > options.endDate) return false
      return true
    })
    .sort((a, b) => a.nightDate.localeCompare(b.nightDate))
}

/**
 * 自然日拆解：白天小睡、00:00 前的夜睡、00:00 后的夜睡。
 * 只统计已完成的睡眠，与自然日总睡眠时长口径一致。
 */
export function buildSleepDayParts(records: readonly SleepRecordLike[], nowMs = Date.now()): SleepDayParts[] {
  const map = new Map<string, SleepDayParts>()

  const ensure = (date: string): SleepDayParts => {
    const existing = map.get(date)
    if (existing) return existing
    const created: SleepDayParts = {
      date,
      daytimeMinutes: 0,
      nightBeforeMidnightMinutes: 0,
      nightAfterMidnightMinutes: 0,
      nightMinutes: 0,
      totalMinutes: 0,
      segments: 0,
    }
    map.set(date, created)
    return created
  }

  // 只统计已完成的睡眠；清晨回笼觉按夜睡归到同一晚（见 classifySleepRecords）。
  // 同一晚 / 同一天的重复或重叠记录先取并集，自然日合计才不会把同一段时间算两遍。
  const buckets = new Map<string, SleepInterval[]>()
  classifySleepRecords(records, nowMs).forEach((interval) => {
    if (interval.ongoing) return
    const key = interval.kind === 'night' ? `night:${interval.nightDate}` : `day:${getBeijingDate(interval.startMs)}`
    const bucket = buckets.get(key) ?? []
    bucket.push(interval)
    buckets.set(key, bucket)
  })

  buckets.forEach((intervals, key) => {
    const isNight = key.startsWith('night:')
    const nightDate = key.slice(key.indexOf(':') + 1)
    mergeSleepIntervals(intervals).forEach((interval) => {
      splitSleepByDay(new Date(interval.startMs), new Date(interval.endMs)).forEach((split) => {
        const parts = ensure(split.date)
        parts.totalMinutes += split.minutes
        parts.segments += 1

        if (!isNight) {
          parts.daytimeMinutes += split.minutes
          return
        }

        if (split.date === nightDate) {
          parts.nightBeforeMidnightMinutes += split.minutes
        } else {
          // 次日 00:00 之后（极端情况下跨多天也统一计入「后一天」）
          parts.nightAfterMidnightMinutes += split.minutes
        }
        parts.nightMinutes = parts.nightBeforeMidnightMinutes + parts.nightAfterMidnightMinutes
      })
    })
  })

  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * 按「醒来日（昨夜完整夜睡 + 当日白天小睡）」聚合睡眠。
 *
 * 婴儿的睡眠稳态是「昨晚睡得怎样 → 今天白天补多少」，所以把整段夜睡归到醒来的那天：
 * - 早上起床后，今天的柱子立刻带着昨夜整觉，不会出现「今天空着」；
 * - 与夜睡分布卡片通过 nightDate 一一对应（夜睡卡片仍按入睡夜晚展示）；
 * - 今天下午/傍晚的小睡还在累计，因此标记 isIncomplete 并在日均中排除。
 */
export function buildSleepCycleDays(
  records: readonly SleepRecordLike[],
  options: SleepTrendOptions = {},
): SleepCycleDay[] {
  const nowMs = options.nowMs ?? Date.now()
  const todayDate = getBeijingDate(nowMs)
  const map = new Map<string, SleepCycleDay>()

  const ensure = (date: string): SleepCycleDay => {
    const existing = map.get(date)
    if (existing) return existing
    const created: SleepCycleDay = {
      date,
      nightDate: null,
      daytimeMinutes: 0,
      daytimeCount: 0,
      nightMinutes: 0,
      nightSegmentCount: 0,
      totalMinutes: 0,
      sleepCount: 0,
      nightBedtime: null,
      nightWakeTime: null,
      nightCrossesMidnight: false,
      isNightOngoing: false,
      isIncomplete: date >= todayDate,
    }
    map.set(date, created)
    return created
  }

  if (options.startDate && options.endDate && options.startDate <= options.endDate) {
    let cursor = options.startDate
    for (let guard = 0; guard < 400 && cursor <= options.endDate; guard += 1) {
      ensure(cursor)
      cursor = shiftDate(cursor, 1)
    }
  }

  const inRange = (date: string): boolean => {
    if (options.startDate && date < options.startDate) return false
    if (options.endDate && date > options.endDate) return false
    return true
  }

  const classified = classifySleepRecords(records, nowMs)

  // 1. 白天小睡：归属到记录所在的那一天
  const daytimeByDate = new Map<string, SleepInterval[]>()
  classified.forEach((interval) => {
    if (interval.kind !== 'daytime') return
    const date = getBeijingDate(interval.startMs)
    if (!inRange(date)) return
    const bucket = daytimeByDate.get(date) ?? []
    bucket.push(interval)
    daytimeByDate.set(date, bucket)
  })

  daytimeByDate.forEach((intervals, date) => {
    const merged = mergeSleepIntervals(intervals)
    const cycle = ensure(date)
    cycle.daytimeCount = merged.length
    cycle.daytimeMinutes = merged.reduce((sum, interval) => sum + intervalMinutes(interval), 0)
    if (merged.some(interval => interval.ongoing)) {
      const finished = merged.filter(interval => !interval.ongoing)
      cycle.isDaytimeOngoing = true
      cycle.isIncomplete = true
      cycle.finishedNaps = {
        count: finished.length,
        minutes: finished.reduce((sum, interval) => sum + intervalMinutes(interval), 0),
      }
    }
  })

  // 2. 夜睡：整段归属到醒来的那一天（极端情况下一天出现两段「夜睡」时累加）
  const nightly = new Map<string, SleepInterval[]>()
  classified.forEach((interval) => {
    if (interval.kind !== 'night') return
    const bucket = nightly.get(interval.nightDate) ?? []
    bucket.push(interval)
    nightly.set(interval.nightDate, bucket)
  })

  interface NightAggregate {
    totalMinutes: number
    segmentCount: number
    ongoing: boolean
    primary: NightSleepEntry
  }
  const byWakeDay = new Map<string, NightAggregate>()

  nightly.forEach((intervals, nightDate) => {
    const entry = buildNightEntry(nightDate, intervals)
    if (entry.totalMinutes <= 0) return

    const wakeDay = entry.wakeTime
      ? getBeijingDate(toMs(entry.wakeTime))
      : shiftDate(nightDate, 1)
    if (!inRange(wakeDay)) {
      // 还在睡的这一晚要等到明早才归属；区间截止到今天时也要让「夜睡进行中」照常显示，
      // 但不把分钟数加进今天的柱子（那段属于明天的醒来日）。
      if (entry.isOngoing && inRange(nightDate)) {
        ensure(nightDate).isNightOngoing = true
      }
      return
    }

    const aggregate = byWakeDay.get(wakeDay) ?? {
      totalMinutes: 0,
      segmentCount: 0,
      ongoing: false,
      primary: entry,
    }
    aggregate.totalMinutes += entry.totalMinutes
    aggregate.segmentCount += entry.segmentCount
    aggregate.ongoing = aggregate.ongoing || entry.isOngoing
    if (entry.totalMinutes > aggregate.primary.totalMinutes) {
      aggregate.primary = entry
    }
    byWakeDay.set(wakeDay, aggregate)
  })

  byWakeDay.forEach((aggregate, wakeDay) => {
    const cycle = ensure(wakeDay)
    cycle.nightDate = aggregate.primary.nightDate
    cycle.nightMinutes = aggregate.totalMinutes
    cycle.nightSegmentCount = aggregate.segmentCount
    cycle.nightBedtime = aggregate.primary.bedtime
    cycle.nightWakeTime = aggregate.primary.wakeTime
    cycle.nightCrossesMidnight = aggregate.primary.crossesMidnight
    cycle.isNightOngoing = aggregate.ongoing
    cycle.isIncomplete = cycle.isIncomplete || aggregate.ongoing
  })

  const result = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date))
  result.forEach((cycle) => {
    // 一个醒来日同样只有 24 小时：夜睡与白天小睡若仍互相覆盖，裁掉超出的白天部分。
    cycle.nightMinutes = Math.min(cycle.nightMinutes, MAX_SLEEP_MINUTES)
    const remainingDayMinutes = Math.max(0, MAX_SLEEP_MINUTES - cycle.nightMinutes)
    cycle.daytimeMinutes = Math.min(cycle.daytimeMinutes, remainingDayMinutes)
    cycle.totalMinutes = cycle.daytimeMinutes + cycle.nightMinutes
    cycle.sleepCount = cycle.daytimeCount + cycle.nightSegmentCount
  })
  return result
}

export function summarizeSleepCycleDays(days: readonly SleepCycleDay[]): SleepCycleSummary {
  const active = days.filter((day) => day.totalMinutes > 0)
  const completed = active.filter((day) => !day.isIncomplete)
  const averageTotalMinutes =
    completed.length > 0
      ? Math.round(completed.reduce((sum, day) => sum + day.totalMinutes, 0) / completed.length)
      : 0

  const peakPool = completed.length > 0 ? completed : active
  const peakDay = peakPool.reduce<SleepCycleDay | null>((best, day) => {
    if (!best || day.totalMinutes > best.totalMinutes) return day
    return best
  }, null)

  return {
    activeDays: active.length,
    completedDays: completed.length,
    averageTotalMinutes,
    peakDay,
    hasIncomplete: days.some((day) => day.isIncomplete),
    hasOngoingNight: days.some((day) => day.isNightOngoing),
  }
}

export function summarizeSleepCoverage(days: readonly SleepCycleDay[]) {
  let napOnlyDays = 0
  let nightOnlyDays = 0
  let pairedDays = 0
  let pairedMinutes = 0
  let napCount = 0
  let napMinutes = 0
  let nightMinutes = 0
  let ongoingSleep = false
  for (const day of days) {
    const naps = day.finishedNaps?.minutes ?? day.daytimeMinutes
    const night = day.isNightOngoing && !day.nightWakeTime ? 0 : day.nightMinutes
    ongoingSleep ||= day.isNightOngoing || !!day.isDaytimeOngoing
    napCount += day.finishedNaps?.count ?? day.daytimeCount
    napMinutes += Math.min(naps, day.daytimeMinutes)
    nightMinutes += night
    if (naps > 0 && night > 0) {
      if (!day.isIncomplete) {
        pairedDays++
        pairedMinutes += day.totalMinutes
      }
    } else if (naps > 0) napOnlyDays++
    else if (night > 0) nightOnlyDays++
  }
  const pairedAverageMinutes = pairedDays >= 3 ? Math.round(pairedMinutes / pairedDays) : null
  const naps = `${napCount} 次小睡 ${formatDurationChinese(napMinutes)}`
  const night = `夜间睡眠 ${formatDurationChinese(nightMinutes)}`
  let sleepText = '暂无睡眠记录'
  if (napMinutes && nightMinutes) sleepText = `已记录${night}、${naps}`
  else if (napMinutes) sleepText = `仅记录 ${naps}，未记录夜间睡眠`
  else if (nightMinutes) sleepText = `仅记录${night}，未记录小睡`
  else if (ongoingSleep) sleepText = '睡眠进行中，暂无已结束的睡段'
  if (ongoingSleep && (napMinutes || nightMinutes)) sleepText += '；另有睡眠进行中'
  if (napMinutes || nightMinutes) {
    sleepText += pairedAverageMinutes === null
      ? '。夜睡和小睡都有记录的已结束日期不足 3 天，暂不算日均'
      : `。${pairedDays} 天同时记录夜睡和小睡，平均记录 ${formatDurationChinese(pairedAverageMinutes)}`
  }
  return { napOnlyDays, nightOnlyDays, pairedDays, pairedAverageMinutes, napCount, napMinutes, nightMinutes, ongoingSleep, sleepText }
}

export function buildSleepTrend(
  records: readonly SleepRecordLike[],
  options: SleepTrendOptions = {},
): SleepTrendResult {
  return {
    days: buildSleepDayParts(records, options.nowMs),
    nights: buildNightSleepEntries(records, options),
    cycles: buildSleepCycleDays(records, options),
  }
}

export function summarizeNightSleep(entries: readonly NightSleepEntry[]): NightSleepSummary {
  const completed = entries.filter((entry) => !entry.isOngoing)

  const average = (values: number[]): number =>
    values.length > 0 ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0

  const averageTenth = (values: number[]): number =>
    values.length > 0
      ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
      : 0

  const averageTotalMinutes = average(completed.map((entry) => entry.totalMinutes))
  const averageBedtimeOffset = average(completed.map((entry) => entry.bedtimeOffsetMinutes))
  const wakeOffsets = completed
    .map((entry) => entry.wakeOffsetMinutes)
    .filter((value): value is number => value !== null)

  // 分段数 - 1 就是这一晚醒来的次数；单段睡眠记 0 次。
  const wakeCounts = completed.map((entry) => Math.max(0, entry.segmentCount - 1))
  const totalWakeCount = wakeCounts.reduce((sum, value) => sum + value, 0)
  const longestStretchMinutes = completed.reduce((best, entry) => {
    const nightLongest = entry.segments.reduce(
      (max, segment) => Math.max(max, segment.durationMinutes),
      0,
    )
    return Math.max(best, nightLongest)
  }, 0)

  const totalMinutesList = completed.map((entry) => entry.totalMinutes)
  const bedtimeOffsets = completed.map((entry) => entry.bedtimeOffsetMinutes)
  // 半个极差：入睡最早与最晚之间的一半，表示「作息前后浮动多少分钟」。
  const bedtimeSpreadMinutes =
    bedtimeOffsets.length > 1
      ? Math.round((Math.max(...bedtimeOffsets) - Math.min(...bedtimeOffsets)) / 2)
      : 0

  const earliest = completed.reduce<NightSleepEntry | null>((best, entry) => {
    if (!best) return entry
    return entry.bedtimeOffsetMinutes < best.bedtimeOffsetMinutes ? entry : best
  }, null)

  const latest = completed.reduce<NightSleepEntry | null>((best, entry) => {
    if (entry.wakeOffsetMinutes === null) return best
    if (!best || best.wakeOffsetMinutes === null) return entry
    return entry.wakeOffsetMinutes > best.wakeOffsetMinutes ? entry : best
  }, null)

  return {
    nightCount: entries.length,
    completedCount: completed.length,
    averageTotalMinutes,
    averageBedtime: completed.length > 0 ? offsetToClockText(averageBedtimeOffset) : null,
    averageWakeTime: wakeOffsets.length > 0 ? offsetToClockText(average(wakeOffsets)) : null,
    averageBeforeMidnightMinutes: average(completed.map((entry) => entry.beforeMidnightMinutes)),
    averageAfterMidnightMinutes: average(completed.map((entry) => entry.afterMidnightMinutes)),
    earliestBedtime: earliest ? offsetToClockText(earliest.bedtimeOffsetMinutes) : null,
    latestWakeTime:
      latest?.wakeOffsetMinutes != null ? offsetToClockText(latest.wakeOffsetMinutes) : null,
    hasOngoing: entries.some((entry) => entry.isOngoing),
    totalWakeCount,
    averageWakeCount: averageTenth(wakeCounts),
    maxWakeCount: wakeCounts.length > 0 ? Math.max(...wakeCounts) : 0,
    longestStretchMinutes,
    shortestTotalMinutes: totalMinutesList.length > 0 ? Math.min(...totalMinutesList) : 0,
    longestTotalMinutes: totalMinutesList.length > 0 ? Math.max(...totalMinutesList) : 0,
    bedtimeSpreadMinutes,
  }
}

/** 时间轴窗口：默认 18:00 → 次日 10:00，有更早入睡或更晚醒来时向外扩到整点。 */
export function computeNightSleepWindow(entries: readonly NightSleepEntry[]): NightSleepWindow {
  let start = 0
  let end = DEFAULT_WINDOW_END_OFFSET

  entries.forEach((entry) => {
    start = Math.min(start, entry.bedtimeOffsetMinutes)
    if (entry.wakeOffsetMinutes !== null) {
      end = Math.max(end, entry.wakeOffsetMinutes)
    }
  })

  const startOffsetMinutes = clamp(Math.floor(start / 60) * 60, WINDOW_MIN_OFFSET, WINDOW_MAX_OFFSET)
  const endOffsetMinutes = clamp(
    Math.ceil(end / 60) * 60,
    startOffsetMinutes + WINDOW_TICK_STEP,
    WINDOW_MAX_OFFSET,
  )

  const ticks: number[] = []
  for (let tick = startOffsetMinutes; tick <= endOffsetMinutes; tick += WINDOW_TICK_STEP) {
    ticks.push(tick)
  }

  return { startOffsetMinutes, endOffsetMinutes, ticks }
}

/** 单晚的渲染条：在 00:00 处切成「前日 / 次日」两段。 */
export function buildNightSleepBars(entry: NightSleepEntry): NightSleepBar[] {
  const anchor = nightAnchorMs(entry.nightDate)
  const bars: NightSleepBar[] = []

  entry.segments.forEach((segment) => {
    const startMs = new Date(segment.startTime).getTime()
    const endMs = segment.endTime
      ? new Date(segment.endTime).getTime()
      : startMs + segment.durationMinutes * MINUTE_MS
    const startOffset = (startMs - anchor) / MINUTE_MS
    const endOffset = (endMs - anchor) / MINUTE_MS

    if (startOffset < MIDNIGHT_OFFSET_MINUTES && endOffset > MIDNIGHT_OFFSET_MINUTES) {
      bars.push({
        segmentId: segment.id,
        phase: 'before',
        startOffsetMinutes: startOffset,
        endOffsetMinutes: MIDNIGHT_OFFSET_MINUTES,
      })
      bars.push({
        segmentId: segment.id,
        phase: 'after',
        startOffsetMinutes: MIDNIGHT_OFFSET_MINUTES,
        endOffsetMinutes: endOffset,
      })
      return
    }

    bars.push({
      segmentId: segment.id,
      phase: startOffset < MIDNIGHT_OFFSET_MINUTES ? 'before' : 'after',
      startOffsetMinutes: startOffset,
      endOffsetMinutes: endOffset,
    })
  })

  return bars.sort((a, b) => a.startOffsetMinutes - b.startOffsetMinutes)
}

/** 跨日文本：4/10 3时30分 · 4/11 6时45分 */
export function formatNightSplitText(entry: NightSleepEntry): string {
  if (entry.beforeMidnightMinutes <= 0) {
    return `仅 ${formatNightDateLabel(entry.nextDate)} 凌晨 ${formatSleepDuration(entry.afterMidnightMinutes)}`
  }
  if (entry.afterMidnightMinutes <= 0) {
    return `仅 ${formatNightDateLabel(entry.nightDate)} 当晚 ${formatSleepDuration(entry.beforeMidnightMinutes)}`
  }
  return `${formatNightDateLabel(entry.nightDate)} ${formatSleepDuration(entry.beforeMidnightMinutes)} · ${formatNightDateLabel(entry.nextDate)} ${formatSleepDuration(entry.afterMidnightMinutes)}`
}
