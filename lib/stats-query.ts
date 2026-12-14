import { getBeijingDateStr, getBeijingDayRange } from './api-helpers.ts'
import { MAX_SLEEP_MINUTES } from './sleep-trend.ts'

export const STATS_DAY_INCLUDE_TOKENS = [
  'feeding',
  'health',
  'sleepSegments',
  'sleepCycle',
  'growth',
  'memo',
] as const

export type StatsDayIncludeToken = (typeof STATS_DAY_INCLUDE_TOKENS)[number]

const VALID_STATS_DAY_INCLUDES = new Set<string>(STATS_DAY_INCLUDE_TOKENS)

export function parseStatsDayInclude(raw: string | null):
  | { valid: true; includes: Set<StatsDayIncludeToken> }
  | { valid: false; error: string } {
  const includes = new Set<StatsDayIncludeToken>()
  if (raw === null || raw.trim() === '') {
    return { valid: true, includes }
  }

  for (const part of raw.split(',')) {
    const token = part.trim()
    if (!token) continue
    if (!VALID_STATS_DAY_INCLUDES.has(token)) {
      return {
        valid: false,
        error: `include 参数无效: ${token}（支持: ${STATS_DAY_INCLUDE_TOKENS.join(', ')}）`,
      }
    }
    includes.add(token as StatsDayIncludeToken)
  }

  return { valid: true, includes }
}

export function parseIncludeHistory(raw: string | null):
  | { valid: true; includeHistory: boolean }
  | { valid: false; error: string } {
  if (raw === null || raw === '') {
    return { valid: true, includeHistory: true }
  }
  if (raw === 'true') {
    return { valid: true, includeHistory: true }
  }
  if (raw === 'false') {
    return { valid: true, includeHistory: false }
  }
  return {
    valid: false,
    error: 'includeHistory 参数无效，仅支持 true 或 false',
  }
}

export interface SleepSegmentInput {
  id: string
  sleepStartTime: Date | null
  sleepEndTime: Date | null
  sleepQuality: string | null
  notes: string | null
}

export interface MergedDaySleepSegment {
  id: string
  sleepStart: string
  sleepEnd: string
  segmentStart: string
  segmentEnd: string
  segmentMinutes: number
  quality: string | null
  note: string | null
  isFullRecord: boolean
}

export interface MergedDaySleepSummary {
  totalMinutes: number
  count: number
  segments: MergedDaySleepSegment[]
}

/**
 * 按北京自然日裁剪并合并重叠睡眠记录，返回与 /api/sleep-summary 一致的 segments 明细。
 */
export function buildMergedDaySleepSegments(
  records: readonly SleepSegmentInput[],
  dateStr: string,
): MergedDaySleepSummary {
  const { start, end } = getBeijingDayRange(dateStr)
  const dayStartMs = start.getTime()
  const dayEndMs = end.getTime()

  type DayInterval = {
    startMs: number
    endMs: number
    recordStartMs: number
    recordEndMs: number
    record: SleepSegmentInput
  }

  const clipped: DayInterval[] = []

  for (const record of records) {
    if (!record.sleepStartTime || !record.sleepEndTime) continue

    const recordStartMs = record.sleepStartTime.getTime()
    const recordEndMs = record.sleepEndTime.getTime()
    if (recordEndMs <= recordStartMs) continue
    if (Math.round((recordEndMs - recordStartMs) / 60000) > MAX_SLEEP_MINUTES) continue

    const startMs = Math.max(recordStartMs, dayStartMs)
    const endMs = Math.min(recordEndMs, dayEndMs + 1)
    if (endMs <= startMs) continue

    clipped.push({ startMs, endMs, recordStartMs, recordEndMs, record })
  }

  clipped.sort((a, b) => a.startMs - b.startMs || b.endMs - a.endMs)

  const merged: DayInterval[] = []
  for (const interval of clipped) {
    const last = merged[merged.length - 1]
    if (last && interval.startMs <= last.endMs) {
      last.startMs = Math.min(last.startMs, interval.startMs)
      last.endMs = Math.max(last.endMs, interval.endMs)
      last.recordStartMs = Math.min(last.recordStartMs, interval.recordStartMs)
      last.recordEndMs = Math.max(last.recordEndMs, interval.recordEndMs)
      continue
    }
    merged.push({ ...interval })
  }

  const segments: MergedDaySleepSegment[] = []
  let totalMinutes = 0
  let count = 0

  for (const interval of merged) {
    const minutes = Math.round((interval.endMs - interval.startMs) / 60000)
    if (minutes <= 0) continue

    segments.push({
      id: interval.record.id,
      sleepStart: new Date(interval.recordStartMs).toISOString(),
      sleepEnd: new Date(interval.recordEndMs).toISOString(),
      segmentStart: new Date(interval.startMs).toISOString(),
      segmentEnd: new Date(interval.endMs).toISOString(),
      segmentMinutes: minutes,
      quality: interval.record.sleepQuality,
      note: interval.record.notes?.trim() || null,
      isFullRecord:
        getBeijingDateStr(new Date(interval.recordStartMs)) === dateStr &&
        getBeijingDateStr(new Date(interval.recordEndMs)) === dateStr,
    })

    totalMinutes += minutes
    count += 1
  }

  return {
    totalMinutes,
    count,
    segments,
  }
}
