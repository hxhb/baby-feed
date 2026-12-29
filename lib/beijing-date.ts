/**
 * 北京时间（UTC+08:00）基础日期与时间原语。
 *
 * 全项目（API 路由、SSR 预加载、客户端组件、RSS 报告、睡眠趋势分析）统一复用
 * 本模块，保证跨宿主机/浏览器时区下的日界线切分与日期推导完全一致。
 */

export const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000
export const DAY_MS = 24 * 60 * 60 * 1000

export function monthAnchor(date: string, offset: number) {
  const [year, month, day] = date.split('-').map(Number)
  const last = new Date(Date.UTC(year, month + offset, 0))
  last.setUTCDate(Math.min(day, last.getUTCDate()))
  return last.toISOString().slice(0, 10)
}

export function calendarAge(birth: string, today: string) {
  if (birth > today || ![birth, today].every(date =>
    /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && monthAnchor(date, 0) === date
  )) return null
  const [birthYear, birthMonth] = birth.split('-').map(Number)
  const [year, month] = today.split('-').map(Number)
  let months = (year - birthYear) * 12 + month - birthMonth
  if (monthAnchor(birth, months) > today) months--
  const next = monthAnchor(birth, months + 1)
  const difference = (date: string) => (getBeijingDateStartMs(today) - getBeijingDateStartMs(date)) / DAY_MS
  return { months, days: difference(monthAnchor(birth, months)), totalDays: difference(birth), next, remaining: -difference(next) }
}

function toTimestampMs(value: Date | string | number): number {
  if (typeof value === 'number') return value
  if (value instanceof Date) return value.getTime()
  return new Date(value).getTime()
}

export function toBeijingShiftedDate(value: Date | string | number): Date {
  return new Date(toTimestampMs(value) + BEIJING_OFFSET_MS)
}

/** 将时间戳/Date/ISO 字符串转为北京时间自然日 YYYY-MM-DD */
export function getBeijingDateStr(value: Date | string | number): string {
  const bj = toBeijingShiftedDate(value)
  const y = bj.getUTCFullYear()
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0')
  const d = String(bj.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** 将时间戳/Date/ISO 字符串转为北京时间 HH:mm */
export function getBeijingTimeStr(value: Date | string | number): string {
  const bj = toBeijingShiftedDate(value)
  const h = String(bj.getUTCHours()).padStart(2, '0')
  const m = String(bj.getUTCMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

/** 获取北京时间小时数 (0-23) */
export function getBeijingHour(value: Date | string | number): number {
  return toBeijingShiftedDate(value).getUTCHours()
}

/** 获取北京时间当日分钟数 (0-1439) */
export function getBeijingMinuteOfDay(value: Date | string | number): number {
  const bj = toBeijingShiftedDate(value)
  return bj.getUTCHours() * 60 + bj.getUTCMinutes()
}

/** 获取某个北京自然日 YYYY-MM-DD 零点对应的 UTC 毫秒时间戳 */
export function getBeijingDateStartMs(dateStr: string): number {
  return Date.parse(`${dateStr}T00:00:00+08:00`)
}

/** 获取某个北京自然日的起止 Date（[00:00:00.000, 23:59:59.999]） */
export function getBeijingDayRange(dateStr: string): { start: Date; end: Date } {
  return {
    start: new Date(`${dateStr}T00:00:00+08:00`),
    end: new Date(`${dateStr}T23:59:59.999+08:00`),
  }
}

/** 按自然日偏移 YYYY-MM-DD（支持正负天数） */
export function shiftBeijingDate(dateStr: string, days: number): string {
  return new Date(Date.parse(`${dateStr}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** 获取当前北京日期 YYYY-MM-DD */
export function getBeijingTodayStr(now: Date | number = Date.now()): string {
  return getBeijingDateStr(now)
}

/** 获取 N 天前的北京日期 YYYY-MM-DD */
export function getBeijingDaysAgoStr(daysAgo: number, now: Date | number = Date.now()): string {
  return shiftBeijingDate(getBeijingTodayStr(now), -daysAgo)
}

/** 按升序枚举闭区间 [startDateStr, endDateStr] 内的所有北京日期 YYYY-MM-DD */
export function enumerateBeijingDates(startDateStr: string, endDateStr: string, maxDays = 400): string[] {
  if (startDateStr > endDateStr) return []
  const dates: string[] = []
  let cursor = startDateStr
  for (let i = 0; i < maxDays && cursor <= endDateStr; i += 1) {
    dates.push(cursor)
    cursor = shiftBeijingDate(cursor, 1)
  }
  return dates
}
