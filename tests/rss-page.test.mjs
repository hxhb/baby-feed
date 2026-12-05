import test from 'node:test'
import assert from 'node:assert/strict'
import { rssResponseFormat } from '../lib/rss-format.ts'
import { renderFeedingRssPage } from '../lib/feeding-rss-page.ts'
import { RSS_DEFAULTS } from '../lib/rss-config.ts'

const options = {
  subscription: { ...RSS_DEFAULTS, name: '家庭日报', id: 'subscription', feedDays: 3 },
  baby: { id: 'baby', name: '小满' },
  now: new Date('2026-10-28T08:00:00Z'),
  siteUrl: 'https://example.invalid',
  records: [{ type: 'FORMULA', startTime: '2026-10-27T08:00:00Z', formulaAmount: 120, breastMilkAmount: null, leftBreastDuration: null, rightBreastDuration: null }],
}

test('browser navigation gets HTML, while RSS clients, wildcards and XML preferences get XML', () => {
  assert.equal(rssResponseFormat(null, 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'), 'html')
  for (const accept of [null, '*/*', 'application/rss+xml', 'application/xml', 'text/xml', 'text/html;q=0,application/xml', 'application/xml,text/html', 'text/html;q=.5,application/rss+xml;q=.9', 'text/html;q=nope']) {
    assert.equal(rssResponseFormat(null, accept), 'xml', String(accept))
  }
  assert.equal(rssResponseFormat('xml', 'text/html'), 'xml')
  assert.equal(rssResponseFormat('html', 'application/rss+xml'), 'html')
  assert.equal(rssResponseFormat('unsupported', '*/*'), 'xml')
})

test('HTML preview shares summaries, preserves independent day expansion and keeps credentials out of markup', () => {
  const html = renderFeedingRssPage(options)
  assert.match(html, /^<!doctype html>/)
  assert.match(html, /name="viewport"/)
  assert.match(html, /name="referrer" content="no-referrer"/)
  assert.match(html, /小满的宝宝日报/)
  assert.match(html, /120 ml/)
  assert.match(html, /复制 RSS 订阅链接/)
  assert.match(html, /此前 7 天/)
  assert.equal((html.match(/<article /g) || []).length, 3)
  assert.equal((html.match(/<details open>/g) || []).length, 1)
  assert.match(html, /src="\/rss-reader.js" defer/)
  assert.doesNotMatch(html, /token=|bfr_|tokenHash/)
})

test('HTML preview escapes arbitrary baby and subscription names instead of interpreting them as markup', () => {
  const html = renderFeedingRssPage({ ...options, baby: { id: 'baby', name: '<img src=x onerror=alert(1)>' }, subscription: { ...options.subscription, name: '</p><script>alert(1)</script>' } })
  assert.doesNotMatch(html, /<img src=x|<script>alert/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.match(html, /&lt;\/p&gt;&lt;script&gt;/)
})

test('today is clearly marked as incomplete and an empty report is a readable page', () => {
  const html = renderFeedingRssPage({ ...options, subscription: { ...options.subscription, includeToday: true }, records: [] })
  assert.match(html, /今日累计/)
  assert.match(html, /今天尚未结束/)
  assert.match(html, /当天暂无喂养记录/)
  assert.doesNotMatch(html, /NaN|Infinity|undefined/)
})
