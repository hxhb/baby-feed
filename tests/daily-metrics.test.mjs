import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildBmiTrend,
  buildStatsRangeAggregation,
  isNightMilkFeeding,
  summarizeDayMetrics,
} from '../lib/daily-metrics.ts'
import { summarizeFeedingDays } from '../lib/feeding-rss.ts'
import { summarizeHealthDays } from '../lib/rss-health.ts'
import { enumerateBeijingDates } from '../lib/beijing-date.ts'
import { girlsLengthForAge } from '../lib/who-growth-standards.ts'

test('summarizeDayMetrics and buildStatsRangeAggregation produce identical single-day metrics', () => {
  const feedings = [
    // Yesterday record (must not leak into 2026-12-14 single-day summary)
    { type: 'FORMULA', startTime: '2026-12-13T12:00:00.000Z', formulaAmount: 150 },
    // Today night milk (01:40 Beijing) -> counts as nightFeeding
    { type: 'BREAST_MILK', startTime: '2026-12-13T17:40:00.000Z', leftBreastDuration: 5, rightBreastDuration: 8 },
    // Today late-night solid food (22:30 Beijing) -> MUST NOT count as nightFeeding
    { type: 'SOLID_FOOD', startTime: '2026-12-14T14:30:00.000Z', solidFoodName: '蛋黄', solidFoodAmount: '半个' },
    // Today bottle milk with legacy FeedingRecord.adGiven=true
    { type: 'BREAST_MILK_BOTTLE', startTime: '2026-12-14T04:00:00.000Z', breastMilkAmount: 90, adGiven: true },
  ]

  // Deliberately unsorted health records + yesterday non-sleep record + cross-midnight sleep + ghost ongoing sleep
  const healths = [
    { id: 'y-weight', type: 'WEIGHT', recordedAt: '2026-12-13T08:00:00.000Z', weight: 10.5 },
    { id: 't-weight-late', type: 'WEIGHT', recordedAt: '2026-12-14T09:00:00.000Z', weight: 11.2 },
    { id: 't-weight-early', type: 'WEIGHT', recordedAt: '2026-12-14T01:00:00.000Z', weight: 11.0 },
    { id: 't-vd', type: 'AD_VITAMIN', recordedAt: '2026-12-14T02:00:00.000Z', adGiven: false, vitaminDGiven: true },
    { id: 't-diaper', type: 'DIAPER', recordedAt: '2026-12-14T03:00:00.000Z', diaperType: 'BOTH' },
    // Cross-midnight sleep: 12-13 21:10 -> 12-14 06:50 (580m total, 410m on 12-14)
    {
      id: 's-night',
      type: 'SLEEP',
      recordedAt: '2026-12-13T22:50:00.000Z',
      sleepStartTime: '2026-12-13T13:10:00.000Z',
      sleepEndTime: '2026-12-13T22:50:00.000Z',
    },
    // Ghost open sleep superseded by later completed nap
    {
      id: 's-ghost',
      type: 'SLEEP',
      recordedAt: '2026-12-14T01:00:00.000Z',
      sleepStartTime: '2026-12-14T01:00:00.000Z',
      sleepEndTime: null,
    },
    // Daytime nap: 12-14 10:45 -> 12-14 12:05 (80m)
    {
      id: 's-nap',
      type: 'SLEEP',
      recordedAt: '2026-12-14T04:05:00.000Z',
      sleepStartTime: '2026-12-14T02:45:00.000Z',
      sleepEndTime: '2026-12-14T04:05:00.000Z',
    },
  ]

  const nowMs = Date.parse('2026-12-14T15:00:00+08:00')
  const day = summarizeDayMetrics(feedings, healths, '2026-12-14', { nowMs })
  const range = buildStatsRangeAggregation(feedings, healths, {
    startDateStr: '2026-12-13',
    endDateStr: '2026-12-14',
    todayStr: '2026-12-14',
    nowMs,
  })
  const rangeToday = range.todayStats
  const cycleToday = range.sleepCycleTrend.find((item) => item.date === '2026-12-14')

  assert.equal(day.breastFeedingCount, rangeToday.breastFeedingCount)
  assert.equal(day.totalBreastDuration, rangeToday.totalBreastDuration)
  assert.equal(day.breastBottleCount, rangeToday.breastBottleCount)
  assert.equal(day.totalBreastMilkAmount, rangeToday.totalBreastMilkAmount)
  assert.equal(day.solidFoodCount, 1)
  assert.equal(rangeToday.solidFoodCount, 1)
  assert.equal(day.nightFeedingCount, 1)
  assert.equal(rangeToday.nightFeedingCount, 1)
  assert.equal(day.adGiven, true)
  assert.equal(rangeToday.adGiven, true)
  assert.equal(day.vitaminDGiven, true)
  assert.equal(rangeToday.vitaminDGiven, true)
  assert.equal(day.peeCount, 1)
  assert.equal(day.poopCount, 1)
  assert.equal(day.peeCount, rangeToday.peeCount)
  assert.equal(day.poopCount, rangeToday.poopCount)
  // Latest measurement by timestamp (11.2), never earlier (11.0) or yesterday (10.5)
  assert.equal(day.weight, 11.2)
  assert.equal(rangeToday.weight, 11.2)
  // Sleep alignment: natural-day = 490, wake-up-day cycle = 660
  assert.equal(day.naturalDaySleep.totalMinutes, 490)
  assert.equal(rangeToday.sleepDurationMinutes, 490)
  assert.equal(day.sleepCycle?.totalMinutes, 660)
  assert.equal(cycleToday?.totalMinutes, 660)
  assert.equal(day.nightSleep?.totalMinutes, 580)
  assert.equal(day.activeOngoingSleep, null)
})

test('night feeding rule is shared and identical across daily-metrics and RSS', () => {
  const records = [
    { type: 'SOLID_FOOD', startTime: '2026-12-14T22:30:00+08:00', leftBreastDuration: null, rightBreastDuration: null, breastMilkAmount: null, formulaAmount: null },
    { type: 'FORMULA', startTime: '2026-12-14T23:10:00+08:00', leftBreastDuration: null, rightBreastDuration: null, breastMilkAmount: null, formulaAmount: 120 },
    { type: 'BREAST_MILK', startTime: '2026-12-14T05:59:00+08:00', leftBreastDuration: 10, rightBreastDuration: 0, breastMilkAmount: null, formulaAmount: null },
    { type: 'BREAST_MILK', startTime: '2026-12-14T06:00:00+08:00', leftBreastDuration: 10, rightBreastDuration: 0, breastMilkAmount: null, formulaAmount: null },
  ]

  assert.equal(isNightMilkFeeding(records[0]), false)
  assert.equal(isNightMilkFeeding(records[1]), true)
  assert.equal(isNightMilkFeeding(records[2]), true)
  assert.equal(isNightMilkFeeding(records[3]), false)

  const rssDay = summarizeFeedingDays(records).get('2026-12-14')
  const metricsDay = summarizeDayMetrics(records, [], '2026-12-14')
  assert.equal(rssDay?.nightCount, 2)
  assert.equal(metricsDay.nightFeedingCount, 2)
})

test('RSS health summary ignores >24h dirty sleep records consistently with sleep-trend', () => {
  const days = summarizeHealthDays(
    [
      {
        type: 'SLEEP',
        recordedAt: '2026-10-27T12:00:00+08:00',
        sleepStartTime: '2026-10-26T00:00:00+08:00',
        sleepEndTime: '2026-10-27T06:00:00+08:00', // 30h dirty record
      },
      {
        type: 'SLEEP',
        recordedAt: '2026-10-27T15:00:00+08:00',
        sleepStartTime: '2026-10-27T13:30:00+08:00',
        sleepEndTime: '2026-10-27T15:00:00+08:00', // 90m valid nap
      },
    ],
    new Date('2026-10-24T00:00:00+08:00'),
    new Date('2026-10-28T00:00:00+08:00'),
    new Date('2026-10-28T10:00:00+08:00'),
  )

  assert.equal(days.get('2026-10-27')?.sleepMinutes, 90)
  assert.equal(days.get('2026-10-27')?.sleepCount, 1)
  assert.equal(days.has('2026-10-26'), false)
})

test('enumerateBeijingDates steps accurately across year boundary', () => {
  assert.deepEqual(enumerateBeijingDates('2026-12-30', '2027-01-02'), [
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
  ])
})

test('buildBmiTrend pairs each weight with closest height within 3 days (tie-breaking by latest)', () => {
  const bmi = buildBmiTrend(
    [
      { recordedAt: '2026-10-10T09:00:00+08:00', weight: 8.1 },
      { recordedAt: '2026-10-11T09:00:00+08:00', weight: 8.2 },
      { recordedAt: '2026-10-20T09:00:00+08:00', weight: 8.4 },
    ],
    [
      { recordedAt: '2026-10-08T09:00:00+08:00', height: 68 },
      { recordedAt: '2026-10-12T09:00:00+08:00', height: 70 },
      { recordedAt: '2026-10-11T08:00:00+08:00', height: 69 },
    ],
  )
  assert.equal(bmi.length, 2)
  // 2026-10-10 is 23h from 10-11 (69) vs 48h from 10-08/10-12 -> picks closest height 69
  assert.equal(bmi[0].date, '2026-10-10')
  assert.equal(bmi[0].height, 69)
  assert.equal(bmi[1].date, '2026-10-11')
  assert.equal(bmi[1].height, 69)

  // Equal distance (2 days earlier vs 2 days later) still tie-breaks to latest timestamp
  const tieBmi = buildBmiTrend(
    [{ recordedAt: '2026-10-10T09:00:00+08:00', weight: 8.1 }],
    [
      { recordedAt: '2026-10-08T09:00:00+08:00', height: 68 },
      { recordedAt: '2026-10-12T09:00:00+08:00', height: 70 },
    ],
  )
  assert.equal(tieBmi[0].height, 70)
  assert.equal(tieBmi[0].bmi, 16.5)
})

test('WHO girls length table is monotonically increasing at month 2 (P97 = 60.9)', () => {
  const m2 = girlsLengthForAge.find(row => row.month === 2)
  assert.ok(m2)
  assert.equal(m2.P97, 60.9)
  assert.ok(m2.P97 > m2.P85 && m2.P85 > m2.P50 && m2.P50 > m2.P15 && m2.P15 > m2.P3)
})
