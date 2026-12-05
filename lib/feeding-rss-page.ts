import { createFeedingReport, escapeXml, renderDayHtml, shiftDate, type FeedingRssOptions } from './feeding-rss.ts'

const icons = {
  feed: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14" stroke-linecap="round"/><circle cx="5" cy="19" r="1.5" fill="currentColor" stroke="none"/></svg>',
  lock: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
}

function dateLabel(date: string) {
  return new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long', timeZone: 'Asia/Shanghai' })
    .format(new Date(`${date}T12:00:00+08:00`))
}

export function renderFeedingRssPage(options: FeedingRssOptions): string {
  const { subscription, baby } = options
  const report = createFeedingReport(options)
  const { now, range, days, healthDays } = report
  const dates = Array.from({ length: subscription.feedDays }, (_, index) => shiftDate(range.lastDate, -index))
  const updated = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(now)
  const reports = dates.map((date, index) => {
    const day = days.get(date)
    const partial = date === range.today
    const health = healthDays.get(date)
    const brief = [day ? `${day.count} 次喂养` : '无喂养记录', health?.diaperCount ? `尿 ${health.peeCount} / 便 ${health.poopCount}` : ''].filter(Boolean).join(' · ')
    return `<article class="day-report" id="day-${date}"><details${index === 0 ? ' open' : ''}><summary><div class="day-title"><span class="day-label">${index === 0 ? '最近一期' : '每日记录'}${partial ? ' · 今日累计' : ''}</span><h2>${escapeXml(dateLabel(date))}</h2><span class="day-year">${date}</span></div><div class="day-brief"><span>${brief}</span><span class="expand-mark" aria-hidden="true">⌄</span></div></summary><div class="day-content">${renderDayHtml(date, report)}</div></details></article>`
  }).join('')
  const dateLinks = dates.map((date, index) => `<a href="#day-${date}" class="date-link${index === 0 ? ' current' : ''}" data-day="${date}"><span>${escapeXml(dateLabel(date))}</span><span>${days.has(date) || healthDays.has(date) ? '有记录' : '无记录'}</span></a>`).join('')
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow,noarchive"><title>${escapeXml(baby.name)}的宝宝日报 · Baby Feed</title><link rel="stylesheet" href="/rss-reader.css"><script src="/rss-reader.js" defer></script></head>
<body><a class="skip-link" href="#reports">跳到宝宝日报</a>
<div class="page-shell">
<header class="site-header"><a class="brand" href="/" aria-label="Baby Feed 首页"><span class="brand-symbol">${icons.feed}</span><span>Baby Feed <span class="brand-divider">/</span> <span class="brand-section">宝宝日报</span></span></a><span class="private-badge">${icons.lock} 私密订阅</span></header>
<section class="page-intro" aria-labelledby="page-title"><div><p class="eyebrow">FEEDING JOURNAL</p><h1 id="page-title">${escapeXml(baby.name)}的宝宝日报<span class="title-dot">.</span></h1><p class="intro-description">${escapeXml(subscription.name)}<span aria-hidden="true"> · </span>每天的喂养、照护与健康记录</p></div><div class="intro-actions"><button class="button button-primary" type="button" data-action="copy">${icons.feed} 复制 RSS 订阅链接</button><button class="button button-secondary" type="button" data-action="xml">查看 XML 源文件 <span aria-hidden="true">↗</span></button></div></section>
<p id="copy-status" role="status" aria-live="polite" class="copy-status"></p><div id="manual-copy" class="manual-copy" hidden><label for="feed-address">选中并复制完整订阅地址</label><textarea id="feed-address" rows="3" readonly spellcheck="false"></textarea></div>
<div class="reading-layout"><main id="reports"><div class="list-heading"><span>${subscription.feedDays} 天宝宝日报</span><span>北京时间 · UTC+8</span></div>${reports}</main>
<aside class="sidebar"><section class="sidebar-card"><p class="eyebrow">ABOUT THIS FEED</p><h2>关于这份日报</h2><dl class="feed-settings"><div><dt>日报范围</dt><dd>${range.firstDate}<br>至 ${range.lastDate}</dd></div><div><dt>趋势对比</dt><dd>每篇与此前 ${subscription.compareDays} 天对比</dd></div><div><dt>最近更新</dt><dd>${updated}</dd></div></dl><p class="sidebar-note">按各类记录的实际天数计算日均。睡眠按自然日拆分、重叠去重；生长测量标明记录日期。缺失记录不代表未发生。</p><div class="privacy-note">${icons.lock}<span>持有链接即可查看，请仅添加到信任的阅读器。</span></div></section>
<nav class="sidebar-card date-navigation" aria-label="选择日报日期"><div class="section-heading"><h2>按日期查看</h2><span>${subscription.feedDays} 篇</span></div>${dateLinks}</nav></aside></div>
<footer class="page-footer"><span>Baby Feed · 用记录陪伴成长</span><span>阅读器建议每 60 分钟更新</span></footer>
</div><noscript><p class="noscript-note">页面可直接阅读。添加订阅时，复制地址栏链接，并将 format 参数设为 xml。</p></noscript></body></html>`
}
