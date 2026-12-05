// Minimal 5-field cron expression matcher.
// Fields: minute hour day-of-month month day-of-week
// Supports: numbers, ranges (1-5), steps (*/N), lists (1,3,5), wildcards (*)
// Does NOT support: @yearly etc aliases, L/W/# extensions

const FIELD_BOUNDS: readonly [number, number][] = [
  [0, 59], // minute
  [0, 23], // hour
  [1, 31], // day-of-month
  [1, 12], // month
  [0, 7],  // day-of-week (0 and 7 = Sunday)
]

function validateFieldSyntax(field: string, min: number, max: number): boolean {
  const parts = field.split(',')
  if (parts.length === 0 || parts.length > 60) return false

  for (const part of parts) {
    if (!part) return false
    if (part === '*') continue

    if (part.includes('/')) {
      const segments = part.split('/')
      if (segments.length !== 2) return false
      const [range, stepStr] = segments
      if (!/^\d+$/.test(stepStr)) return false
      const step = Number.parseInt(stepStr, 10)
      if (!Number.isInteger(step) || step < 1 || step > max - min + 1) return false
      if (range === '*') continue
      if (range.includes('-')) {
        const rangeSegs = range.split('-')
        if (rangeSegs.length !== 2 || !/^\d+$/.test(rangeSegs[0]) || !/^\d+$/.test(rangeSegs[1])) return false
        const start = Number.parseInt(rangeSegs[0], 10)
        const end = Number.parseInt(rangeSegs[1], 10)
        if (start < min || end > max || start > end) return false
      } else {
        if (!/^\d+$/.test(range)) return false
        const start = Number.parseInt(range, 10)
        if (start < min || start > max) return false
      }
    } else if (part.includes('-')) {
      const rangeSegs = part.split('-')
      if (rangeSegs.length !== 2 || !/^\d+$/.test(rangeSegs[0]) || !/^\d+$/.test(rangeSegs[1])) return false
      const start = Number.parseInt(rangeSegs[0], 10)
      const end = Number.parseInt(rangeSegs[1], 10)
      if (start < min || end > max || start > end) return false
    } else {
      if (!/^\d+$/.test(part)) return false
      const val = Number.parseInt(part, 10)
      if (val < min || val > max) return false
    }
  }
  return true
}

function parseField(field: string, min: number, max: number): Set<number> {
  const values = new Set<number>()
  const parts = field.split(',')
  // Cap parts to prevent DoS with extremely long comma-separated lists
  const safeParts = parts.slice(0, 60)

  for (const part of safeParts) {
    if (part === '*') {
      for (let i = min; i <= max; i++) values.add(i)
    } else if (part.includes('/')) {
      const [range, stepStr] = part.split('/')
      const step = parseInt(stepStr, 10)
      if (!Number.isInteger(step) || step <= 0) continue
      let start = min
      let end = max
      if (range !== '*') {
        if (range.includes('-')) {
          const [s, e] = range.split('-').map(Number)
          if (!Number.isInteger(s) || !Number.isInteger(e) || s > e) continue
          start = s
          end = e
        } else {
          const parsedStart = parseInt(range, 10)
          if (!Number.isInteger(parsedStart)) continue
          start = parsedStart
        }
      }
      start = Math.max(min, Math.min(max, start))
      end = Math.max(min, Math.min(max, end))
      if (start > end) continue
      for (let i = start; i <= end; i += step) values.add(i)
    } else if (part.includes('-')) {
      const [start, end] = part.split('-').map(Number)
      if (!Number.isInteger(start) || !Number.isInteger(end) || start > end) continue
      const clampedStart = Math.max(min, Math.min(max, start))
      const clampedEnd = Math.max(min, Math.min(max, end))
      for (let i = clampedStart; i <= clampedEnd; i++) values.add(i)
    } else {
      const value = parseInt(part, 10)
      if (Number.isInteger(value) && value >= min && value <= max) {
        values.add(value)
      }
    }
  }

  return values
}

export function validateCronExpression(cronExpr: string): string | null {
  const fields = cronExpr.trim().split(/\s+/)
  if (fields.length !== 5) {
    return 'triggerConfig.cronExpr 必须是有效的5段cron表达式'
  }
  if (/\/0(?:\D|$)/.test(cronExpr)) {
    return 'cron 步进值不能为 0'
  }

  for (let i = 0; i < 5; i++) {
    const [min, max] = FIELD_BOUNDS[i]
    if (!validateFieldSyntax(fields[i], min, max)) {
      return 'triggerConfig.cronExpr 格式或数值范围无效'
    }
  }

  const minutes = parseField(fields[0], 0, 59)
  const hours = parseField(fields[1], 0, 23)
  if (minutes.size >= 60 && hours.size >= 24) {
    return '不允许每分钟触发的 cron 表达式'
  }

  return null
}

/**
 * Check if a Date matches a cron expression.
 * @param cronExpr 5-field cron: "min hour dom month dow"
 * @param date The date to check — uses UTC getters (caller should pass a timezone-shifted Date)
 */
export function cronMatchesDate(cronExpr: string, date: Date): boolean {
  const fields = cronExpr.trim().split(/\s+/)
  if (fields.length !== 5) return false

  const minute = date.getUTCMinutes()
  const hour = date.getUTCHours()
  const dayOfMonth = date.getUTCDate()
  const month = date.getUTCMonth() + 1 // 1-12
  const dayOfWeek = date.getUTCDay() // 0=Sun

  const minutes = parseField(fields[0], 0, 59)
  const hours = parseField(fields[1], 0, 23)
  const doms = parseField(fields[2], 1, 31)
  const months = parseField(fields[3], 1, 12)
  const dows = parseField(fields[4], 0, 7) // 0 and 7 both = Sunday

  // Normalize: convert 7 to 0 for Sunday
  const normalizedDows = new Set<number>()
  for (const d of dows) {
    normalizedDows.add(d === 7 ? 0 : d)
  }

  return (
    minutes.has(minute) &&
    hours.has(hour) &&
    doms.has(dayOfMonth) &&
    months.has(month) &&
    normalizedDows.has(dayOfWeek)
  )
}
