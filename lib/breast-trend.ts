import { formatDurationChinese } from './time.ts'

/**
 * 亲喂趋势的纯数据整理层。
 *
 * 图表里「亲喂时长」是右轴的一条曲线，密集区间看不清每天的具体分钟数，
 * 所以这里把每日时长/次数整理成可精确读取的结构：tooltip、明细条、汇总共用同一套文本。
 */

export interface BreastDaySource {
  date: string
  totalBreastDuration: number
  breastFeedingCount: number
}

export interface BreastDailyRow {
  date: string
  label: string
  minutes: number
  sessions: number
  hasRecord: boolean
  durationText: string
  sessionsText: string
  tooltipText: string
}

export interface BreastDailySummary {
  totalMinutes: number
  totalSessions: number
  activeDays: number
  averageMinutes: number
  peakMinutes: number
  peakDate: string | null
  peakLabel: string | null
  hasRecord: boolean
}

function toFiniteNumber(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** 分钟数 → 中文时长；0 分钟对亲喂来说意味着「没喂」，用文字区分 0 与缺失 */
export function formatBreastDuration(minutes: number | null | undefined): string {
  const safe = Math.max(0, Math.round(toFiniteNumber(minutes)))
  if (safe === 0) return '无亲喂'
  return formatDurationChinese(safe)
}

/** 亲喂次数文本，0 次显示「无记录」而不是「0次」，避免与缺少数据混淆 */
export function formatBreastSessions(sessions: number | null | undefined): string {
  const safe = Math.max(0, Math.round(toFiniteNumber(sessions)))
  return safe > 0 ? `${safe}次` : '无记录'
}

/** YYYY-MM-DD → M/D（与 X 轴刻度一致，不补零） */
export function formatBreastDayLabel(date: string): string {
  if (typeof date !== 'string') return ''
  const parts = date.split('-')
  if (parts.length < 3) return date
  const month = Number(parts[1])
  const day = Number(parts[2])
  if (!Number.isFinite(month) || !Number.isFinite(day)) return date
  return `${month}/${day}`
}

export function buildBreastDailyRows(days: readonly BreastDaySource[] | null | undefined): BreastDailyRow[] {
  if (!days?.length) return []
  return days.map((day) => {
    const minutes = Math.max(0, Math.round(toFiniteNumber(day.totalBreastDuration)))
    const sessions = Math.max(0, Math.round(toFiniteNumber(day.breastFeedingCount)))
    const hasRecord = minutes > 0 || sessions > 0
    const durationText = formatBreastDuration(minutes)
    const sessionsText = formatBreastSessions(sessions)
    return {
      date: day.date,
      label: formatBreastDayLabel(day.date),
      minutes,
      sessions,
      hasRecord,
      durationText,
      sessionsText,
      tooltipText: hasRecord ? `${durationText}（${sessionsText}）` : '无亲喂',
    }
  })
}

export function summarizeBreastDaily(rows: readonly BreastDailyRow[] | null | undefined): BreastDailySummary {
  const list = rows ?? []
  let totalMinutes = 0
  let totalSessions = 0
  let activeDays = 0
  let peakMinutes = 0
  let peakDate: string | null = null
  let peakLabel: string | null = null

  for (const row of list) {
    totalMinutes += row.minutes
    totalSessions += row.sessions
    if (row.hasRecord) activeDays += 1
    if (row.minutes > peakMinutes) {
      peakMinutes = row.minutes
      peakDate = row.date
      peakLabel = row.label
    }
  }

  return {
    totalMinutes,
    totalSessions,
    activeDays,
    averageMinutes: activeDays > 0 ? Math.round(totalMinutes / activeDays) : 0,
    peakMinutes,
    peakDate,
    peakLabel,
    hasRecord: totalMinutes > 0 || totalSessions > 0,
  }
}
