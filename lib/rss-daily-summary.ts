import type { FeedingReport } from './feeding-rss.ts'
import { shiftDate } from './rss-dates.ts'
import { escapeXml, formatNumber, describeChange, formatSleepMinutes } from './rss-html.ts'
import { measurementAsOf } from './rss-health.ts'
import { timelineUrl } from './timeline-location.ts'

export interface ComparisonRow { label: string; current: string; average: string; change: string; coverage: number }

export function comparisonRows(date: string, report: FeedingReport): ComparisonRow[] {
  const previousDates = Array.from({ length: report.compareDays }, (_, index) => shiftDate(date, -index - 1))
  const priorFeeding = previousDates.flatMap(key => report.days.has(key) ? [report.days.get(key)!] : [])
  const priorHealth = previousDates.flatMap(key => report.healthDays.has(key) ? [report.healthDays.get(key)!] : [])
  const rows: ComparisonRow[] = []
  const add = (label: string, value: number, unit: string, values: number[]) => {
    const average = values.reduce((sum, item) => sum + item, 0) / values.length
    rows.push({ label, current: `${formatNumber(value)} ${unit}`, average: values.length ? `${formatNumber(average)} ${unit}（${values.length}天）` : '无记录', change: values.length ? describeChange(value, average) : '—', coverage: values.length })
  }
  const feeding = report.days.get(date)
  if (feeding) {
    add('喂养次数', feeding.count, '次', priorFeeding.map(item => item.count))
    if (feeding.breastCount) add('亲喂时长', feeding.breastMinutes, '分钟', priorFeeding.filter(item => item.breastCount > 0).map(item => item.breastMinutes))
    if (feeding.bottleCount + feeding.formulaCount) add('瓶喂奶量', feeding.milkMl, 'ml', priorFeeding.filter(item => item.bottleCount + item.formulaCount > 0).map(item => item.milkMl))
    if (feeding.solidCount || priorFeeding.some(item => item.solidCount)) add('辅食次数', feeding.solidCount, '次', priorFeeding.map(item => item.solidCount))
    if (feeding.nightCount || priorFeeding.some(item => item.nightCount)) add('夜间喂奶', feeding.nightCount, '次', priorFeeding.map(item => item.nightCount))
  }
  const health = report.healthDays.get(date)
  if (health?.diaperCount) {
    const previous = priorHealth.filter(item => item.diaperCount > 0)
    add('尿记录', health.peeCount, '次', previous.map(item => item.peeCount))
    add('便记录', health.poopCount, '次', previous.map(item => item.poopCount))
  }
  if (health?.sleepCount) add('已记录睡眠', health.sleepMinutes, '分钟', priorHealth.filter(item => item.sleepCount > 0).map(item => item.sleepMinutes))
  return rows
}

function repeats(values: string[]) {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return Array.from(counts, ([value, count]) => count > 1 ? `${value} × ${count}` : value).join('；')
}

export function careOverviewRows(date: string, report: FeedingReport): [string, string][] {
  const health = report.healthDays.get(date)
  const feeding = report.days.get(date)
  let diaper = '未记录'
  if (health?.diaperCount) {
    diaper = `换尿布 ${health.diaperCount} 次；尿 ${health.peeCount} 次、便 ${health.poopCount} 次${health.mixedCount ? `（含 ${health.mixedCount} 次混合，换尿布不重复计数）` : ''}`
    if (health.diaperStatuses.length) diaper += `；状态：${repeats(health.diaperStatuses)}`
  }
  let sleep = health?.sleepCount ? `${formatSleepMinutes(health.sleepMinutes)}，${health.sleepCount} 段（跨日拆分，重叠时段去重）` : '无已完成的睡眠记录'
  if (health?.unfinishedSleeps.length) sleep += `；未计时长：${health.unfinishedSleeps.join('；')}`
  const readings = health?.temperatures ?? []
  const latest = readings[readings.length - 1]
  const temperatures = readings.map(item => item.value)
  const min = Math.min(...temperatures)
  const max = Math.max(...temperatures)
  const temperature = latest ? `${min === max ? formatNumber(max) : `${formatNumber(min)}–${formatNumber(max)}`} °C；最近 ${latest.at} ${formatNumber(latest.value)} °C，共 ${readings.length} 次` : '未记录'
  const growth: string[] = []
  for (const [type, label, unit] of [['WEIGHT', '体重', 'kg'], ['HEIGHT', '身高', 'cm']] as const) {
    const measurement = measurementAsOf(report.healthRecords, type, date, report.now)
    growth.push(measurement ? `${label} ${formatNumber(measurement.value)} ${unit}（${measurement.date === date ? `当天 ${measurement.time}` : `最近 ${measurement.date}`}）` : `${label}未记录`)
  }
  const ad = health?.adGiven || feeding?.adGiven ? '已记录补充' : health?.adKnown ? '记录为未补充' : '未记录'
  const vitaminD = health?.vitaminDGiven ? '已记录补充' : health?.vitaminDKnown ? '记录为未补充' : '未记录'
  return [['排泄', diaper], ['睡眠', sleep], ['体温', temperature], ['生长测量', growth.join('；')], ['补充剂', `维生素 AD：${ad}；维生素 D：${vitaminD}`]]
}

export function reportEvents(date: string, report: FeedingReport) {
  return [...(report.days.get(date)?.events ?? []), ...(report.healthDays.get(date)?.events ?? [])].sort((a, b) => a.at.localeCompare(b.at))
}

function renderRows(rows: [string, string][]) {
  return rows.map(([label, value]) => `<tr><th scope="row">${escapeXml(label)}</th><td>${escapeXml(value)}</td></tr>`).join('')
}

export function renderCareOverview(date: string, report: FeedingReport) {
  const rows = careOverviewRows(date, report)
  const events = reportEvents(date, report)
  return '<section class="care-overview"><h3>健康与照护</h3><div class="table-scroll"><table><tbody>' + renderRows(rows) + '</tbody></table></div>' +
    (events.length ? '<h3>当天事件与观察</h3><ul>' + events.map(item => `<li><strong>${escapeXml(item.at)}</strong> ${escapeXml(item.text)}</li>`).join('') + '</ul>' : '') + '</section>'
}

export function renderReportHistory(date: string, report: FeedingReport) {
  const dates = Array.from({ length: report.compareDays }, (_, index) => shiftDate(date, -index - 1))
  const link = (key: string) => `<a href="${escapeXml(timelineUrl(report.babyId, key, report.siteUrl))}">${key}</a>`
  let html = '<h3>近期喂养记录</h3><div class="table-scroll"><table><thead><tr><th>日期</th><th>喂养（次）</th><th>瓶喂（ml）</th><th>亲喂（分）</th></tr></thead><tbody>'
  for (const key of dates) {
    const item = report.days.get(key)
    html += item ? `<tr><td>${link(key)}</td><td>${item.count}</td><td>${item.bottleCount + item.formulaCount ? formatNumber(item.milkMl) : '—'}</td><td>${item.breastCount ? formatNumber(item.breastMinutes) : '—'}</td></tr>` : `<tr><td>${link(key)}</td><td colspan="3">未记录</td></tr>`
  }
  html += '</tbody></table></div>'
  if (dates.some(key => {
    const day = report.healthDays.get(key)
    return day && (day.diaperCount || day.sleepCount || day.temperatures.length)
  })) {
    html += '<h3>近期照护记录</h3><div class="table-scroll"><table><thead><tr><th>日期</th><th>尿/便（次）</th><th>睡眠（分）</th><th>体温最高（°C）</th></tr></thead><tbody>'
    for (const key of dates) {
      const day = report.healthDays.get(key)
      const diaper = day?.diaperCount ? `${day.peeCount}/${day.poopCount}` : '—'
      const sleep = day?.sleepCount ? formatNumber(day.sleepMinutes) : '—'
      const temperature = day?.temperatures.length ? formatNumber(Math.max(...day.temperatures.map(item => item.value))) : '—'
      html += `<tr><td>${link(key)}</td><td>${diaper}</td><td>${sleep}</td><td>${temperature}</td></tr>`
    }
    html += '</tbody></table></div>'
  }
  return html
}

// Only semantic tables/lists/text: stripping every style and class leaves the same information order.
export function renderCompactRssDay(date: string, report: FeedingReport) {
  const day = report.days.get(date)
  const partial = date === report.range.today
  const rows: [string, string][] = []
  if (day) {
    rows.push(['喂养', `${day.count} 次（含辅食）；亲喂 ${day.breastCount}、母乳瓶喂 ${day.bottleCount}、奶粉 ${day.formulaCount}、辅食 ${day.solidCount}；夜间喂奶 ${day.nightCount} 次`])
    if (day.breastCount) rows.push(['亲喂', `${day.breastCount} 次 / ${formatNumber(day.breastMinutes)} 分钟（不估算亲喂奶量）`])
    rows.push(['瓶喂奶量', day.bottleCount + day.formulaCount ? `${formatNumber(day.milkMl)} ml（母乳 ${formatNumber(day.breastMilkMl)} ml + 奶粉 ${formatNumber(day.formulaMl)} ml）` : '未记录瓶喂奶量；亲喂不换算为 ml'])
    if (day.solidCount) rows.push(['辅食', `${day.solidCount} 次${day.solidFoods.length ? `：${repeats(day.solidFoods)}` : ''}`])
  } else rows.push(['喂养', '当天暂无喂养记录；这不代表实际未喂养。'])
  rows.push(...careOverviewRows(date, report))
  let html = '<p>北京时间（UTC+8）；统计仅反映已记录内容，未记录不等于未发生。' + (partial ? '今天尚未结束，以下为今日累计。' : '') + '</p><h3>每日概览</h3><table><tbody>' + renderRows(rows) + '</tbody></table>'
  const events = reportEvents(date, report)
  if (events.length) html += '<h3>当天事件与观察</h3><ul>' + events.map(item => `<li><strong>${escapeXml(item.at)}</strong> ${escapeXml(item.text)}</li>`).join('') + '</ul>'
  const comparisons = comparisonRows(date, report)
  const priorCount = Array.from({ length: report.compareDays }, (_, index) => report.days.has(shiftDate(date, -index - 1))).filter(Boolean).length
  html += `<h3>与此前 ${report.compareDays} 天对比</h3><p>${shiftDate(date, -report.compareDays)} 至 ${shiftDate(date, -1)}，喂养 ${priorCount}/${report.compareDays} 天有记录。各指标按该类记录的实际天数计算，无记录不按 0 处理。</p>`
  if (comparisons.length) {
    html += '<table><thead><tr><th>指标</th><th>当天</th><th>此前日均（记录天数）</th><th>变化</th></tr></thead><tbody>' + comparisons.map(item => `<tr><th scope="row">${escapeXml(item.label)}</th><td>${escapeXml(item.current)}</td><td>${escapeXml(item.average)}</td><td>${escapeXml(item.change)}</td></tr>`).join('') + '</tbody></table>'
  } else html += '<p>记录不足，暂不计算变化比例。</p>'
  html += renderReportHistory(date, report)
  html += `<p>— 表示未记录或不适用。<a href="${escapeXml(timelineUrl(report.babyId, date, report.siteUrl))}">查看 ${date} 当日时间轴</a>（需登录）。</p>`
  // The feed body deliberately contains no presentation attributes or layout-only wrappers.
  return html.replace(/<\/?div\b[^>]*>/g, '')
}
