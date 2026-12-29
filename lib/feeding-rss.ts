import type { RssConfig } from './rss-config.ts'

import { beijingDate, shiftDate } from './rss-dates.ts'
import { getBeijingDateStartMs, getBeijingTimeStr } from './beijing-date.ts'
import { applyFeedingToRow, createEmptyDailyStatsRow } from './daily-metrics.ts'
import { escapeXml, formatNumber } from './rss-html.ts'
import { summarizeHealthDays, type HealthDay, type RssHealthRecord } from './rss-health.ts'
import { comparisonRows, renderCareOverview, renderCompactRssDay, renderReportHistory } from './rss-daily-summary.ts'
import { timelineUrl } from './timeline-location.ts'
export { beijingDate, shiftDate } from './rss-dates.ts'
export { escapeXml, formatNumber, describeChange } from './rss-html.ts'

export interface RssFeedingRecord {
  type: string
  startTime: Date | string
  leftBreastDuration: number | null
  rightBreastDuration: number | null
  breastMilkAmount: number | null
  formulaAmount: number | null
  solidFoodName?: string | null
  solidFoodAmount?: string | null
  adGiven?: boolean | null
  notes?: string | null
}

export interface FeedingDay {
  date: string
  count: number
  breastCount: number
  breastMinutes: number
  bottleCount: number
  breastMilkMl: number
  formulaCount: number
  formulaMl: number
  milkMl: number
  measuredBottleCount: number
  solidCount: number
  nightCount: number
  solidFoods: string[]
  adGiven: boolean
  events: { at: string; text: string }[]
}

export function rssDateRange(config: Pick<RssConfig, 'feedDays' | 'compareDays' | 'includeToday'>, now = new Date()) {
  const today = beijingDate(now)
  const lastDate = config.includeToday ? today : shiftDate(today, -1)
  const firstDate = shiftDate(lastDate, 1 - config.feedDays)
  const rangeStart = new Date(getBeijingDateStartMs(shiftDate(firstDate, -config.compareDays)))
  // A half-open range excludes future records, including the rest of today.
  const rangeEnd = config.includeToday ? now : new Date(getBeijingDateStartMs(today))
  return { today, lastDate, firstDate, rangeStart, rangeEnd }
}

export function summarizeFeedingDays(records: RssFeedingRecord[]): Map<string, FeedingDay> {
  const grouped = new Map<string, { row: ReturnType<typeof createEmptyDailyStatsRow>; solidFoods: string[]; events: FeedingDay['events'] }>()
  for (const record of records) {
    if (!['BREAST_MILK', 'BREAST_MILK_BOTTLE', 'FORMULA', 'SOLID_FOOD'].includes(record.type)) continue
    const time = new Date(record.startTime)
    const date = beijingDate(time)
    const day = grouped.get(date) ?? { row: createEmptyDailyStatsRow(date), solidFoods: [], events: [] }
    applyFeedingToRow(day.row, record)
    if (record.notes) day.events.push({ at: getBeijingTimeStr(time), text: `喂养备注：${record.notes}` })
    if (record.type === 'SOLID_FOOD' && record.solidFoodName) {
      day.solidFoods.push(`${record.solidFoodName}${record.solidFoodAmount ? ` ${record.solidFoodAmount}` : ''}`)
    }
    grouped.set(date, day)
  }
  const days = new Map<string, FeedingDay>()
  for (const [date, { row, solidFoods, events }] of grouped) {
    days.set(date, {
      date, solidFoods, events, adGiven: row.adGiven,
      count: row.breastFeedingCount + row.breastBottleCount + row.formulaCount + row.solidFoodCount,
      breastCount: row.breastFeedingCount, breastMinutes: row.totalBreastDuration,
      bottleCount: row.breastBottleCount, breastMilkMl: row.totalBreastMilkAmount,
      formulaCount: row.formulaCount, formulaMl: row.totalFormulaAmount,
      milkMl: row.totalBreastMilkAmount + row.totalFormulaAmount, measuredBottleCount: row.measuredBottleCount,
      solidCount: row.solidFoodCount, nightCount: row.nightFeedingCount,
    })
  }
  return days
}

export function renderDayHtml(date: string, report: FeedingReport): string {
  const { days, compareDays } = report
  const partial = date === report.range.today
  const day = days.get(date)
  const previousDates = Array.from({ length: compareDays }, (_, index) => shiftDate(date, -index - 1))
  const previous = previousDates.flatMap(key => days.has(key) ? [days.get(key)!] : [])
  const lines = ['<div class="report-content" style="font-family:system-ui,sans-serif;line-height:1.7;color:#24344b">']
  if (partial) lines.push('<p class="partial-note" style="padding:12px 16px;background:#fff8e8;border-radius:12px;color:#805d1a">今天尚未结束，以下为截至订阅抓取时的累计，不能直接视作全天趋势。</p>')
  lines.push('<h3>每日喂养总结</h3>')
  if (!day) {
    lines.push('<p class="empty-note">当天暂无喂养记录；这不代表实际未喂养。</p>')
  } else {
    const metrics = [
      ['已记录瓶喂量', day.milkMl > 0 ? `${formatNumber(day.milkMl)} ml` : '未记录', `${day.measuredBottleCount}/${day.bottleCount + day.formulaCount} 次瓶喂有量`],
      ['喂养记录', `${day.count} 次`, `亲喂 ${day.breastCount} 次 · 母乳瓶喂 ${day.bottleCount} 次 · 奶粉 ${day.formulaCount} 次 · 辅食 ${day.solidCount} 次`],
      ['亲喂时长', day.breastMinutes ? `${formatNumber(day.breastMinutes)} 分钟` : '未记录', '左右侧合计，不换算为奶量'],
      ['夜间喂奶', day.nightCount ? `${day.nightCount} 次` : '未记录', '北京时间 22:00–06:00，不含辅食'],
    ]
    lines.push('<dl class="summary-grid">')
    for (const [label, value, detail] of metrics) {
      lines.push(`<div class="metric" style="margin:0 0 12px;padding:18px;border:1px solid #e5ecf2;border-radius:14px"><dt style="font-size:13px;color:#62748a">${label}</dt><dd style="margin:6px 0;font-size:26px;font-weight:700;line-height:1.3">${value}</dd><dd style="margin:0;font-size:12px;color:#62748a">${detail}</dd></div>`)
    }
    lines.push('</dl><p class="footnote">奶量仅含瓶喂母乳与奶粉，不估算亲喂奶量。喂养次数包含辅食。</p>')
  }
  lines.push(`<section class="comparison"><div class="section-heading"><h3>与此前 ${compareDays} 天对比</h3><span class="coverage">${previous.length}/${compareDays} 天有记录</span></div>`)
  lines.push(`<p class="comparison-caption">窗口：${previousDates[previousDates.length - 1]} 至 ${previousDates[0]}。各指标按该类记录的实际天数计算，无记录不按 0 处理；记录可能不完整。</p>`)
  const comparisons = comparisonRows(date, report)
  if (comparisons.length) {
    lines.push('<ul class="comparison-list" style="list-style:none;padding:0">')
    for (const item of comparisons) {
      lines.push(`<li style="padding:14px 0;border-bottom:1px solid #e9eef3"><div class="comparison-value"><strong>${escapeXml(item.label)}</strong><span>${escapeXml(item.current)}</span></div><div class="comparison-detail"><span>此前日均 ${escapeXml(item.average)}</span><span class="change">${escapeXml(item.change)}</span></div></li>`)
    }
    lines.push('</ul>')
  } else lines.push('<p class="empty-note">记录不足，暂不计算变化比例。</p>')
  lines.push('</section>', renderCareOverview(date, report), '<section class="history">', renderReportHistory(date, report), '</section>')
  lines.push(`<p class="footnote">统计仅反映已记录内容；— 表示未记录或不适用。<a href="${escapeXml(timelineUrl(report.babyId, date))}">查看当日时间轴 ↗</a></p></div>`)
  return lines.join('')
}

export interface FeedingRssOptions {
  subscription: RssConfig & { id: string }
  baby: { id: string; name: string }
  records: RssFeedingRecord[]
  healthRecords?: RssHealthRecord[]
  siteUrl: string
  now?: Date
}

export interface FeedingReport {
  now: Date
  range: ReturnType<typeof rssDateRange>
  days: Map<string, FeedingDay>
  healthDays: Map<string, HealthDay>
  healthRecords: RssHealthRecord[]
  compareDays: number
  babyId: string
  siteUrl: string
}

export function createFeedingReport(options: FeedingRssOptions): FeedingReport {
  const now = options.now ?? new Date()
  const range = rssDateRange(options.subscription, now)
  const records = options.records.filter(record => {
    const time = new Date(record.startTime).getTime()
    return time >= range.rangeStart.getTime() && time < range.rangeEnd.getTime()
  })
  const healthRecords = options.healthRecords ?? []
  return { now, range, days: summarizeFeedingDays(records), healthRecords,
    healthDays: summarizeHealthDays(healthRecords, range.rangeStart, range.rangeEnd, now),
    compareDays: options.subscription.compareDays, babyId: options.baby.id, siteUrl: options.siteUrl }
}

export function renderFeedingRss(options: FeedingRssOptions): string {
  const { subscription, baby, siteUrl } = options
  const report = createFeedingReport(options)
  const { now, range } = report
  const link = timelineUrl(baby.id, range.lastDate, siteUrl)
  const items = Array.from({ length: subscription.feedDays }, (_, index) => {
    const date = shiftDate(range.lastDate, -index)
    const partial = date === range.today
    // Stable per subscription/baby/day even after edits or key rotation. No credentials in XML.
    const guid = `baby-feed:feeding:${subscription.id}:${baby.id}:${date}`
    const published = partial ? new Date(getBeijingDateStartMs(date)) : new Date(getBeijingDateStartMs(shiftDate(date, 1)))
    const title = `${date} ${baby.name}的宝宝日报${partial ? '（今日累计）' : ''}`
    return `<item><title>${escapeXml(title)}</title><link>${escapeXml(timelineUrl(baby.id, date, siteUrl))}</link>` +
      `<guid isPermaLink="false">${escapeXml(guid)}</guid><pubDate>${published.toUTCString()}</pubDate>` +
      `<description>${escapeXml(renderCompactRssDay(date, report))}</description></item>`
  })
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<rss version="2.0"><channel>' +
    `<title>${escapeXml(`${baby.name}的宝宝日报 · ${subscription.name}`)}</title>` +
    `<link>${escapeXml(link)}</link><description>每天的喂养、排泄、睡眠与健康记录及近期对比（北京时间）</description>` +
    `<language>zh-cn</language><lastBuildDate>${now.toUTCString()}</lastBuildDate><ttl>60</ttl>` +
    items.join('') + '</channel></rss>'
}
