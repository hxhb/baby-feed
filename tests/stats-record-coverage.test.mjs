import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildStatsRangeAggregation, compareRecordWeeks, comparisonWindow } from '../lib/daily-metrics.ts'
import { shiftBeijingDate } from '../lib/beijing-date.ts'
import { summarizeFeedingDays, createFeedingReport } from '../lib/feeding-rss.ts'
import { comparisonRows, renderCompactRssDay } from '../lib/rss-daily-summary.ts'

const today = '2026-12-26'
const options = {
  startDateStr: '2026-12-20', endDateStr: today, todayStr: today,
  nowMs: Date.parse(`${today}T13:00:00+08:00`),
}
const feed = (date, type, fields = {}, time = '12:00') => ({ type, startTime: `${date}T${time}:00+08:00`, ...fields })
const sleep = (start, end) => ({
  id: start, type: 'SLEEP', recordedAt: start, sleepStartTime: start, sleepEndTime: end,
})
const night = date => sleep(`${shiftBeijingDate(date, -1)}T21:00:00+08:00`, `${date}T06:00:00+08:00`)
const nap = date => sleep(`${date}T12:00:00+08:00`, `${date}T12:30:00+08:00`)

test('混合喂养按各自记录日计算，亲喂不折算，辅食不计夜奶', () => {
  const feeds = [
    feed('2026-12-20', 'FORMULA', { formulaAmount: 120, adGiven: true }),
    feed('2026-12-21', 'BREAST_MILK', { leftBreastDuration: 10 }, '03:00'),
    feed('2026-12-22', 'SOLID_FOOD', {}, '22:00'),
  ]
  const result = buildStatsRangeAggregation(feeds, [
    { id: 'd', type: 'AD_VITAMIN', recordedAt: '2026-12-21T11:00:00+08:00', vitaminDGiven: true },
    { id: 'pee', type: 'DIAPER', recordedAt: '2026-12-22T13:00:00+08:00', diaperType: 'PEE' },
  ], options)
  const { summary } = result
  assert.equal(summary.feedingDays, 3)
  assert.equal(summary.feedingCount, 3)
  assert.equal(summary.averageFeedingCount, 1)
  assert.equal(summary.bottleDays, 1)
  assert.equal(summary.averageBottleMl, 120)
  assert.equal(summary.milkMl, 120)
  assert.equal(summary.nursingCount, 1)
  assert.equal(summary.solidDays, 1)
  assert.equal(summary.solidMeals, 1)
  assert.equal(summary.milkDays, 2)
  assert.equal(summary.nightDays, 1)
  assert.equal(summary.nightCount, 1)
  assert.equal(summary.averageNightCount, 0.5)
  assert.equal(summary.adDays, 1)
  assert.equal(summary.vitaminDDays, 1)
  assert.equal(summary.diaperDays, 1)
  assert.equal(summary.poopCount, 0)
  assert.equal(result.totalStats.totalFeedings, 3)
  assert.equal(result.totalStats.totalBreastDuration, 10)
})

test('无时长亲喂和缺量瓶喂保留次数，不将缺量当作零摄入', () => {
  const feeds = [
    feed('2026-12-20', 'BREAST_MILK'),
    feed('2026-12-21', 'FORMULA', { formulaAmount: 0 }),
    feed('2026-12-21', 'BREAST_MILK_BOTTLE'),
  ]
  const { summary } = buildStatsRangeAggregation(feeds, [], options)
  assert.equal(summary.nursingCount, 1)
  assert.equal(summary.bottleCount, 2)
  assert.equal(summary.measuredBottleCount, 0)
  assert.equal(summary.feedingDays, 2)
  assert.equal(summary.milkMl, null)
  assert.equal(summary.averageBottleMl, null)
  const partial = [...feeds, feed('2026-12-21', 'FORMULA', { formulaAmount: 90 })]
  const mixed = buildStatsRangeAggregation(partial, [], options).summary
  assert.equal(mixed.measuredBottleCount, 1)
  assert.equal(mixed.averageBottleMl, 90)
  assert.equal(summarizeFeedingDays(partial).get('2026-12-21').milkMl, 90)
  const onlySolid = buildStatsRangeAggregation([feed(today, 'SOLID_FOOD')], [], options).summary
  assert.equal(onlySolid.nightCount, 0)
  assert.equal(onlySolid.averageNightCount, null)
})

test('历史小睡、仅夜睡、今日和进行中不推算全天睡眠', () => {
  const summarize = records => buildStatsRangeAggregation([], records, options).summary
  const onlyNap = summarize([nap('2026-12-21')])
  assert.equal(onlyNap.sleepDays, 1)
  assert.equal(onlyNap.sleepMinutes, 30)
  assert.equal(onlyNap.pairedAverageMinutes, null)
  assert.match(onlyNap.sleepText, /仅记录 1 次小睡 30分钟，未记录夜间睡眠/)
  const onlyNight = summarize([night('2026-12-21')])
  assert.equal(onlyNight.nightOnlyDays, 1)
  assert.equal(onlyNight.nightMinutes, 540)
  assert.match(onlyNight.sleepText, /未记录小睡/)
  const mixed = summarize([night('2026-12-21'), nap('2026-12-21'), night(today), nap(today)])
  assert.equal(mixed.pairedDays, 1)
  assert.equal(mixed.pairedAverageMinutes, null)
  const ongoing = summarize([sleep(`${today}T12:30:00+08:00`, null)])
  assert.equal(ongoing.ongoingSleep, true)
  assert.equal(ongoing.napMinutes, 0)
  assert.match(ongoing.sleepText, /进行中/)
  const ongoingNight = summarize([sleep('2026-12-25T22:00:00+08:00', null)])
  assert.equal(ongoingNight.ongoingSleep, true)
  assert.equal(ongoingNight.nightMinutes, 0)
  assert.equal(summarize([]).sleepText, '暂无睡眠记录')
})

test('比较窗口跨年，排除今天，各项按独立样本数判断是否可比较', () => {
  const window = comparisonWindow('2027-01-04', '2027-01-04')
  assert.deepEqual(window, {
    recent: { start: '2026-12-28', end: '2027-01-03' },
    previous: { start: '2026-12-21', end: '2026-12-27' },
  })
  const feeds = [feed('2027-01-04', 'FORMULA', { formulaAmount: 999 })]
  const sleeps = []
  for (const [week, amount] of [[window.previous, 120], [window.recent, 150]]) {
    for (let index = 0; index < 4; index++) {
      const date = shiftBeijingDate(week.start, index)
      feeds.push(feed(date, 'FORMULA', { formulaAmount: amount }, amount === 120 ? '22:30' : '12:00'))
      sleeps.push(night(date))
      if (amount === 120 || index < 3) sleeps.push(nap(date))
    }
  }
  const report = buildStatsRangeAggregation(feeds, sleeps, {
    startDateStr: window.previous.start, endDateStr: '2027-01-04', todayStr: '2027-01-04',
    nowMs: Date.parse('2027-01-04T13:00:00+08:00'),
  })
  const comparison = compareRecordWeeks(report, window)
  assert.equal(comparison.feeding.change, 0)
  assert.equal(comparison.bottle.change, 30)
  assert.equal(comparison.night.change, -1)
  assert.deepEqual(comparison.sleep, { recentDays: 3, previousDays: 4, change: null })
  assert.equal(report.summary.pairedAverageMinutes, 570)
})

test('RSS 只比较有量日，纯亲喂没有 0 ml，辅食日不纳入夜奶分母', () => {
  const report = createFeedingReport({
    now: new Date(options.nowMs), baby: { id: 'example', name: '示例' }, siteUrl: 'https://example.test',
    subscription: { feedDays: 3, compareDays: 5, includeToday: false },
    records: [
      feed('2026-12-21', 'SOLID_FOOD'), feed('2026-12-22', 'FORMULA'),
      feed('2026-12-23', 'FORMULA', { formulaAmount: 90 }),
      feed('2026-12-24', 'BREAST_MILK'),
      feed('2026-12-25', 'FORMULA', { formulaAmount: 120 }, '23:00'),
    ],
  })
  const rows = comparisonRows('2026-12-25', report)
  assert.equal(rows.find(row => row.label === '瓶喂奶量').coverage, 1)
  assert.equal(rows.find(row => row.label === '夜间喂奶').coverage, 3)
  assert.match(renderCompactRssDay('2026-12-24', report), /未记录瓶喂奶量/)
  assert.doesNotMatch(renderCompactRssDay('2026-12-24', report), /<td>0 ml/)
})

test('洞察不按缺失数据预警或评判，双周对比仅在洞察展示', () => {
  const source = readFileSync(new URL('../components/Stats.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /consecutiveNoPoopDays|feedingRegularity|normalTempDays|abnormalTempDays|已连续.*未记录大便|天未服用|奶量总计/)
  assert.match(source, /所选区间暂无大小便记录/)
  assert.match(source, /不代表免疫覆盖/)
  assert.match(source, /记录不足，暂不比较/)
  const [beforeInsights, insights] = source.split("{activeSubpage === 'insights' && (")
  assert.doesNotMatch(beforeInsights, /<WeeklyComparison\b/)
  assert.equal(insights.match(/<WeeklyComparison\b/g)?.length, 1)
})
