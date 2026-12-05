import test from 'node:test'
import assert from 'node:assert/strict'
import { RSS_DEFAULTS, pickRssConfig, validateRssConfig } from '../lib/rss-config.ts'
import { generateRssToken, hashRssToken, isRssToken } from '../lib/rss-token.ts'
import { rssDateRange, summarizeFeedingDays, renderFeedingRss, describeChange, escapeXml } from '../lib/feeding-rss.ts'

const now = new Date('2026-01-01T16:30:00Z') // January 2, 00:30 in Beijing
const config = { ...RSS_DEFAULTS, name: '家庭日报', id: 'subscription-1', feedDays: 2, compareDays: 3 }
const record = (startTime, type = 'FORMULA', fields = {}) => ({
  startTime, type, leftBreastDuration: null, rightBreastDuration: null, breastMilkAmount: null, formulaAmount: 100, ...fields,
})
const render = (records, overrides = {}) => renderFeedingRss({
  subscription: config, baby: { id: 'baby-1', name: '小宝' }, siteUrl: 'https://example.com', records, now, ...overrides,
})

// Explicitly test calendar and query boundaries independently of the host time zone.
test('RSS windows use Beijing days across year boundaries and exclude today by default', () => {
  const range = rssDateRange(config, now)
  assert.equal(range.today, '2026-01-02')
  assert.equal(range.lastDate, '2026-01-01')
  assert.equal(range.firstDate, '2025-12-31')
  assert.equal(range.rangeStart.toISOString(), '2025-12-27T16:00:00.000Z')
  assert.equal(range.rangeEnd.toISOString(), '2026-01-01T16:00:00.000Z')
  const live = rssDateRange({ ...config, includeToday: true }, now)
  assert.equal(live.lastDate, '2026-01-02')
  assert.equal(live.rangeEnd, now)
})

test('daily totals keep breast duration separate from measured milk and exclude solid food from night milk feeds', () => {
  const days = summarizeFeedingDays([
    record('2026-01-01T15:59:59Z'),
    record('2026-01-01T16:00:00Z', 'BREAST_MILK', { leftBreastDuration: 10, rightBreastDuration: 5, formulaAmount: 999 }),
    record('2026-01-01T16:05:00Z', 'BREAST_MILK_BOTTLE', { breastMilkAmount: 80 }),
    record('2026-01-01T16:10:00Z', 'SOLID_FOOD'),
  ])
  assert.equal(days.size, 2)
  assert.equal(days.get('2026-01-01').formulaMl, 100)
  const day = days.get('2026-01-02')
  assert.equal(day.count, 3)
  assert.equal(day.milkMl, 80)
  assert.equal(day.breastMinutes, 15)
  assert.equal(day.nightCount, 2)
  assert.equal(day.solidCount, 1)
})

test('RSS has daily items, stable non-secret GUIDs and excludes future records', () => {
  const xml = render([record('2026-01-01T00:00:00Z'), record('2026-01-01T16:00:00Z', 'FORMULA', { formulaAmount: 9999 })])
  assert.equal((xml.match(/<item>/g) || []).length, 2)
  assert.match(xml, /<rss version="2.0">/)
  assert.match(xml, /<guid isPermaLink="false">baby-feed:feeding:subscription-1:baby-1:2026-01-01<\/guid>/)
  assert.match(xml, /<pubDate>Thu, 01 Jan 2026 16:00:00 GMT<\/pubDate>/)
  assert.doesNotMatch(xml, /9999|token=|bfr_/)
  assert.match(xml, /当天暂无喂养记录/)
  const live = render([record('2026-01-01T16:10:00Z'), record('2026-01-01T16:31:00Z', 'FORMULA', { formulaAmount: 9999 })], { subscription: { ...config, includeToday: true } })
  assert.match(live, /今日累计/)
  assert.match(live, /今天尚未结束/)
  assert.doesNotMatch(live, /9999/)
})

test('comparisons use only prior days with records, label missing days and avoid division by zero', () => {
  const xml = render([
    record('2025-12-29T00:00:00Z'), // prior window for Jan 1
    record('2026-01-01T00:00:00Z', 'FORMULA', { formulaAmount: 200 }),
  ])
  assert.match(xml, /1\/3 天有记录/)
  assert.match(xml, /增加 100（100%）/)
  assert.match(xml, /无记录不按 0 处理/)
  assert.equal(describeChange(100, 0), '增加 100（基线为 0，不计算百分比）')
  assert.equal(describeChange(0, 0), '持平')
  assert.equal(describeChange(50, 100), '减少 50（50%）')
  assert.doesNotMatch(render([]), /NaN|Infinity/)
})

test('untrusted names cannot break RSS XML or inject HTML', () => {
  const xml = render([], { baby: { id: 'baby-1', name: '<script>&"\u0001]]>' }, subscription: { ...config, name: '<img src=x>' } })
  assert.doesNotMatch(xml, /<script>|<img|\u0001|\]\]>/)
  assert.match(xml, /&lt;script&gt;&amp;&quot;/)
  assert.equal(escapeXml('<>&"\''), '&lt;&gt;&amp;&quot;&apos;')
})

test('configuration enforces bounded integers and strips ownership and token fields', () => {
  const body = { ...config, userId: 'other', tokenHash: 'overwritten', babyId: 'other' }
  assert.equal(validateRssConfig(body), null)
  assert.deepEqual(Object.keys(pickRssConfig(body)), ['name', 'feedDays', 'compareDays', 'includeToday', 'active'])
  for (const patch of [{ feedDays: 0 }, { feedDays: 61 }, { compareDays: 31 }, { compareDays: 1.5 }, { feedDays: '7' }, { includeToday: 'false' }, { active: null }, { name: ' ' }, { name: 'x'.repeat(101) }]) {
    assert.equal(typeof validateRssConfig({ ...config, ...patch }), 'string')
  }
})

test('RSS tokens are random, have their own credential namespace and only persist as SHA-256 hashes', () => {
  const first = generateRssToken()
  const second = generateRssToken()
  assert.ok(isRssToken(first.token))
  assert.notEqual(first.token, second.token)
  assert.equal(first.tokenHash, hashRssToken(first.token))
  assert.match(first.tokenHash, /^[a-f0-9]{64}$/)
  assert.notEqual(first.tokenHash, first.token)
  assert.equal(isRssToken(null), false)
  assert.equal(isRssToken('bfk_' + 'a'.repeat(64)), false)
  assert.equal(isRssToken('bfr_' + 'a'.repeat(63)), false)
})
