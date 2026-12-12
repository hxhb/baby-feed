/**
 * Shared API route helpers
 * Centralizes common constants and server-side time utilities
 */

// Common no-cache response headers used by all API routes
export const noStoreHeaders = {
  'Cache-Control': 'no-store, max-age=0',
  'Pragma': 'no-cache',
} as const

/**
 * Convert a Date to Beijing time date string (YYYY-MM-DD)
 */
export function getBeijingDateStr(date: Date): string {
  const utcMs = date.getTime()
  const bj = new Date(utcMs + 8 * 60 * 60 * 1000)
  const y = bj.getUTCFullYear()
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0')
  const d = String(bj.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Get the start and end of a Beijing time day
 */
export function getBeijingDayRange(dateStr: string) {
  const start = new Date(`${dateStr}T00:00:00+08:00`)
  const end = new Date(`${dateStr}T23:59:59.999+08:00`)
  return { start, end }
}

/**
 * Get today's date string in Beijing time (YYYY-MM-DD)
 */
export function getBeijingTodayStr(): string {
  return getBeijingDateStr(new Date())
}

/**
 * Get the date string N days ago in Beijing time (YYYY-MM-DD)
 */
export function getBeijingDaysAgoStr(daysAgo: number): string {
  return getBeijingDateStr(new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000))
}

/**
 * Build a Prisma OR clause that captures health records for a date range,
 * including SLEEP records whose sleepStartTime falls in range (cross-midnight).
 *
 * Use inside a `where` block: `OR: buildSleepAwareOrClause(start, end)`
 */
export const SLEEP_QUERY_PADDING_MS = 12 * 60 * 60 * 1000
export const ONGOING_SLEEP_LOOKBACK_MS = 24 * 60 * 60 * 1000

export function buildSleepAwareOrClause(start: Date, end: Date, sleepPaddingMs = 0) {
  const clauses: Record<string, unknown>[] = [
    { recordedAt: { gte: start, lte: end } },
    { type: 'SLEEP', sleepStartTime: { gte: start, lte: end } },
    { type: 'SLEEP', sleepStartTime: { lte: end }, sleepEndTime: { gt: start } },
    // 跨午夜仍在进行中的睡眠（sleepEndTime 为 null）：回溯 24 小时，
    // 保证次日的首页、时间轴和 /api/health?date=今天 都能看到昨晚未结束的睡眠，
    // 且不会把更早遗忘的旧记录拖进后续日期。
    {
      type: 'SLEEP',
      sleepEndTime: null,
      sleepStartTime: {
        gte: new Date(start.getTime() - ONGOING_SLEEP_LOOKBACK_MS),
        lte: end,
      },
    },
  ]

  if (sleepPaddingMs > 0) {
    // 区间首日 00:00 之后才入睡的夜睡、末日跨过 00:00 继续睡的夜睡，
    // 起止点可能都落在区间之外，需要外扩后再按夜晚归属过滤。
    clauses.push({
      type: 'SLEEP',
      sleepStartTime: {
        gte: new Date(start.getTime() - sleepPaddingMs),
        lte: new Date(end.getTime() + sleepPaddingMs),
      },
    })
  }

  return clauses
}

/**
 * Split a time span across natural Beijing-day boundaries.
 *
 * Walks day-by-day from `startMs` to `endMs` and invokes `callback` for each
 * calendar-day segment with:
 *   - `dayStr`          – the Beijing date string (YYYY-MM-DD)
 *   - `durationMinutes` – minutes attributed to that day
 */
export function splitDurationByBeijingDay(
  startMs: number,
  endMs: number,
  callback: (dayStr: string, durationMinutes: number) => void,
): void {
  if (endMs <= startMs) return

  let cursor = startMs
  while (cursor < endMs) {
    const dayStr = getBeijingDateStr(new Date(cursor))
    const { end: dayEnd } = getBeijingDayRange(dayStr)
    const segmentEnd = Math.min(endMs, dayEnd.getTime() + 1) // +1 to include 23:59:59.999
    const segmentMin = Math.round((segmentEnd - cursor) / (60 * 1000))
    if (segmentMin > 0) {
      callback(dayStr, segmentMin)
    }
    cursor = dayEnd.getTime() + 1
  }
}
