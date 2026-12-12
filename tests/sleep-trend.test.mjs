import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildNightSleepBars,
  buildNightSleepEntries,
  buildSleepCycleDays,
  buildSleepDayParts,
  buildSleepTrend,
  classifySleepInterval,
  computeNightSleepWindow,
  formatNightSplitText,
  formatSleepClock,
  offsetToClockText,
  splitSleepByDay,
  summarizeNightSleep,
  summarizeSleepCycleDays,
} from '../lib/sleep-trend.ts'

const record = (id, startTime, endTime) => ({ id, startTime, endTime })

test('classifySleepInterval assigns cross-midnight and early-morning sleep to the night before', () => {
  assert.deepEqual(
    classifySleepInterval('2026-04-10T20:30:00+08:00', '2026-04-11T06:30:00+08:00'),
    { kind: 'night', nightDate: '2026-04-10' },
  )
  assert.deepEqual(
    classifySleepInterval('2026-04-11T00:20:00+08:00', '2026-04-11T07:00:00+08:00'),
    { kind: 'night', nightDate: '2026-04-10' },
  )
  assert.deepEqual(
    classifySleepInterval('2026-04-11T05:10:00+08:00', '2026-04-11T05:50:00+08:00'),
    { kind: 'night', nightDate: '2026-04-10' },
  )
})

test('classifySleepInterval keeps evening naps out of night sleep', () => {
  assert.deepEqual(
    classifySleepInterval('2026-04-11T18:15:00+08:00', '2026-04-11T19:00:00+08:00'),
    { kind: 'daytime', nightDate: '2026-04-11' },
  )
  assert.deepEqual(
    classifySleepInterval('2026-04-11T19:30:00+08:00', '2026-04-11T20:10:00+08:00'),
    { kind: 'daytime', nightDate: '2026-04-11' },
  )
  assert.deepEqual(
    classifySleepInterval('2026-04-11T09:35:00+08:00', '2026-04-11T10:15:00+08:00'),
    { kind: 'daytime', nightDate: '2026-04-11' },
  )
})

test('classifySleepInterval treats a long late-evening sleep as night sleep', () => {
  assert.deepEqual(
    classifySleepInterval('2026-04-11T21:10:00+08:00', '2026-04-11T23:30:00+08:00'),
    { kind: 'night', nightDate: '2026-04-11' },
  )
})

test('splitSleepByDay cuts a span at Beijing midnight', () => {
  assert.deepEqual(splitSleepByDay('2026-04-10T20:30:00+08:00', '2026-04-11T06:30:00+08:00'), [
    { date: '2026-04-10', minutes: 210 },
    { date: '2026-04-11', minutes: 390 },
  ])
})

test('buildNightSleepEntries reports one overnight sleep with cross-day shares', () => {
  const nights = buildNightSleepEntries([
    record('a', '2026-04-10T20:30:00+08:00', '2026-04-11T06:30:00+08:00'),
  ])

  assert.equal(nights.length, 1)
  const [night] = nights
  assert.equal(night.nightDate, '2026-04-10')
  assert.equal(night.nextDate, '2026-04-11')
  assert.equal(night.totalMinutes, 600)
  assert.equal(night.beforeMidnightMinutes, 210)
  assert.equal(night.afterMidnightMinutes, 390)
  assert.equal(night.bedtimeOffsetMinutes, 150)
  assert.equal(night.wakeOffsetMinutes, 750)
  assert.equal(night.segmentCount, 1)
  assert.equal(night.wakeGapMinutes, 0)
  assert.equal(night.crossesMidnight, true)
  assert.equal(night.isOngoing, false)
})

test('buildNightSleepEntries merges night wakings into one night without counting the gap', () => {
  const nights = buildNightSleepEntries([
    record('a', '2026-04-10T20:30:00+08:00', '2026-04-11T01:30:00+08:00'),
    record('b', '2026-04-11T02:00:00+08:00', '2026-04-11T06:30:00+08:00'),
  ])

  assert.equal(nights.length, 1)
  const [night] = nights
  assert.equal(night.segmentCount, 2)
  assert.equal(night.totalMinutes, 570)
  assert.equal(night.wakeGapMinutes, 30)
  assert.equal(night.beforeMidnightMinutes, 210)
  assert.equal(night.afterMidnightMinutes, 360)
  assert.equal(night.bedtimeOffsetMinutes, 150)
  assert.equal(night.wakeOffsetMinutes, 750)
})

test('a bedtime after midnight still belongs to the previous night', () => {
  const [night] = buildNightSleepEntries([
    record('a', '2026-04-11T00:20:00+08:00', '2026-04-11T07:00:00+08:00'),
  ])

  assert.equal(night.nightDate, '2026-04-10')
  assert.equal(night.beforeMidnightMinutes, 0)
  assert.equal(night.afterMidnightMinutes, 400)
  assert.equal(formatNightSplitText(night), '仅 4/11 凌晨 6时40分')
})

test('day parts reconcile with natural-day totals and separate daytime naps', () => {
  const days = buildSleepDayParts([
    record('a', '2026-04-10T20:30:00+08:00', '2026-04-11T06:30:00+08:00'),
    record('b', '2026-04-10T13:35:00+08:00', '2026-04-10T14:35:00+08:00'),
    record('c', '2026-04-11T09:35:00+08:00', '2026-04-11T10:15:00+08:00'),
  ])

  assert.equal(days.length, 2)
  const first = days[0]
  assert.equal(first.date, '2026-04-10')
  assert.equal(first.daytimeMinutes, 60)
  assert.equal(first.nightBeforeMidnightMinutes, 210)
  assert.equal(first.nightAfterMidnightMinutes, 0)
  assert.equal(first.nightMinutes, 210)
  assert.equal(first.totalMinutes, 270)

  const second = days[1]
  assert.equal(second.date, '2026-04-11')
  assert.equal(second.daytimeMinutes, 40)
  assert.equal(second.nightAfterMidnightMinutes, 390)
  assert.equal(second.totalMinutes, 430)

  assert.equal(
    days.reduce((sum, day) => sum + day.totalMinutes, 0),
    270 + 430,
  )
})

test('average bedtime of 23:40 and 00:20 lands on midnight, not noon', () => {
  const nights = buildNightSleepEntries([
    record('a', '2026-04-10T23:40:00+08:00', '2026-04-11T06:00:00+08:00'),
    record('b', '2026-04-12T00:20:00+08:00', '2026-04-12T07:00:00+08:00'),
  ])

  assert.deepEqual(nights.map((night) => night.nightDate), ['2026-04-10', '2026-04-11'])
  const summary = summarizeNightSleep(nights)
  assert.equal(summary.averageBedtime, '00:00')
  assert.equal(summary.averageWakeTime, '06:30')
})

test('ongoing sleep is shown but kept out of the averages', () => {
  const nights = buildNightSleepEntries(
    [
      record('a', '2026-04-11T20:30:00+08:00', '2026-04-12T06:30:00+08:00'),
      record('b', '2026-04-13T02:00:00+08:00', null),
    ],
    { nowMs: new Date('2026-04-13T03:00:00+08:00').getTime() },
  )

  assert.equal(nights.length, 2)
  const ongoing = nights.find((night) => night.nightDate === '2026-04-12')
  assert.equal(ongoing.isOngoing, true)
  assert.equal(ongoing.totalMinutes, 60)
  assert.equal(ongoing.wakeTime, null)

  const summary = summarizeNightSleep(nights)
  assert.equal(summary.completedCount, 1)
  assert.equal(summary.averageTotalMinutes, 600)
  assert.equal(summary.hasOngoing, true)
})

test('summary exposes night wakings, longest stretch, and bedtime spread', () => {
  const nights = buildNightSleepEntries([
    record('a', '2026-04-10T21:00:00+08:00', '2026-04-11T06:00:00+08:00'),
    record('b1', '2026-04-11T21:30:00+08:00', '2026-04-12T02:00:00+08:00'),
    record('b2', '2026-04-12T02:40:00+08:00', '2026-04-12T07:10:00+08:00'),
  ])

  const summary = summarizeNightSleep(nights)
  assert.equal(summary.completedCount, 2)
  assert.equal(summary.totalWakeCount, 1)
  assert.equal(summary.averageWakeCount, 0.5)
  assert.equal(summary.maxWakeCount, 1)
  assert.equal(summary.longestStretchMinutes, 540)
  assert.equal(summary.shortestTotalMinutes, 540)
  assert.equal(summary.longestTotalMinutes, 540)
  assert.equal(summary.bedtimeSpreadMinutes, 15)
})

test('nights are filtered to the nights that touch the selected range', () => {
  const trend = buildSleepTrend(
    [
      record('before', '2026-04-07T20:00:00+08:00', '2026-04-08T06:00:00+08:00'),
      record('inside', '2026-04-09T20:00:00+08:00', '2026-04-10T06:00:00+08:00'),
      record('after', '2026-04-12T20:00:00+08:00', '2026-04-13T06:00:00+08:00'),
    ],
    { startDate: '2026-04-08', endDate: '2026-04-10' },
  )

  assert.deepEqual(trend.nights.map((night) => night.nightDate), ['2026-04-07', '2026-04-09'])
})

test('a forgotten open sleep record is ignored instead of running for months', () => {
  const nights = buildNightSleepEntries(
    [
      record('stale', '2026-04-11T02:00:00+08:00', null),
      record('fresh', '2026-04-11T20:30:00+08:00', '2026-04-12T06:30:00+08:00'),
    ],
    { nowMs: new Date('2026-04-12T09:00:00+08:00').getTime() },
  )

  assert.deepEqual(nights.map((night) => night.nightDate), ['2026-04-11'])
  assert.equal(nights[0].isOngoing, false)
})

test('night timeline bars split at midnight', () => {
  const [night] = buildNightSleepEntries([
    record('a', '2026-04-10T20:30:00+08:00', '2026-04-11T06:30:00+08:00'),
  ])

  assert.deepEqual(buildNightSleepBars(night), [
    { segmentId: 'a', phase: 'before', startOffsetMinutes: 150, endOffsetMinutes: 360 },
    { segmentId: 'a', phase: 'after', startOffsetMinutes: 360, endOffsetMinutes: 750 },
  ])
})

test('timeline window expands for early bedtimes and late wake-ups', () => {
  const nights = buildNightSleepEntries([
    record('a', '2026-04-10T17:30:00+08:00', '2026-04-11T10:40:00+08:00'),
  ])
  const window = computeNightSleepWindow(nights)

  assert.equal(window.startOffsetMinutes, -60)
  assert.equal(window.endOffsetMinutes, 1020)
  assert.equal(window.ticks[0], -60)
  assert.equal(window.ticks.at(-1), 1020)
})

test('clock helpers render offsets across midnight', () => {
  assert.equal(formatSleepClock(1500), '01:00')
  assert.equal(formatSleepClock(-30), '23:30')
  assert.equal(offsetToClockText(150), '20:30')
  assert.equal(offsetToClockText(360), '00:00')
  assert.equal(offsetToClockText(750), '06:30')
})

test('buildSleepCycleDays keeps overnight sleep whole on its bedtime day instead of splitting at midnight', () => {
  const cycles = buildSleepCycleDays(
    [
      record('nap1', '2026-04-10T13:30:00+08:00', '2026-04-10T14:30:00+08:00'),
      record('night1', '2026-04-10T20:00:00+08:00', '2026-04-11T08:00:00+08:00'),
      record('nap2', '2026-04-11T10:00:00+08:00', '2026-04-11T11:00:00+08:00'),
    ],
    {
      startDate: '2026-04-10',
      endDate: '2026-04-11',
      nowMs: new Date('2026-04-12T12:00:00+08:00').getTime(),
    },
  )

  assert.equal(cycles.length, 2)
  assert.equal(cycles[0].date, '2026-04-10')
  assert.equal(cycles[0].daytimeMinutes, 60)
  assert.equal(cycles[0].daytimeCount, 1)
  assert.equal(cycles[0].nightMinutes, 720)
  assert.equal(cycles[0].nightSegmentCount, 1)
  assert.equal(cycles[0].totalMinutes, 780)
  assert.equal(cycles[0].sleepCount, 2)
  assert.equal(cycles[0].nightCrossesMidnight, true)
  assert.equal(cycles[0].isIncomplete, false)

  // 次日不再被塞入前一天晚上的后半夜 8 小时
  assert.equal(cycles[1].date, '2026-04-11')
  assert.equal(cycles[1].daytimeMinutes, 60)
  assert.equal(cycles[1].nightMinutes, 0)
  assert.equal(cycles[1].totalMinutes, 60)
  assert.equal(cycles[1].isIncomplete, false)
})

test('buildSleepCycleDays merges post-midnight night wakings onto the bedtime cycle day', () => {
  const cycles = buildSleepCycleDays(
    [
      record('n1', '2026-04-10T20:30:00+08:00', '2026-04-11T01:30:00+08:00'),
      record('n2', '2026-04-11T02:00:00+08:00', '2026-04-11T06:30:00+08:00'),
      record('nap', '2026-04-11T13:00:00+08:00', '2026-04-11T14:00:00+08:00'),
    ],
    {
      startDate: '2026-04-10',
      endDate: '2026-04-11',
      nowMs: new Date('2026-04-12T12:00:00+08:00').getTime(),
    },
  )

  assert.equal(cycles[0].date, '2026-04-10')
  assert.equal(cycles[0].nightMinutes, 570)
  assert.equal(cycles[0].nightSegmentCount, 2)
  assert.equal(cycles[0].totalMinutes, 570)

  assert.equal(cycles[1].date, '2026-04-11')
  assert.equal(cycles[1].daytimeMinutes, 60)
  assert.equal(cycles[1].nightMinutes, 0)
  assert.equal(cycles[1].totalMinutes, 60)
})

test('buildSleepCycleDays marks today pending and summarizeSleepCycleDays excludes it from averages', () => {
  const cycles = buildSleepCycleDays(
    [
      record('d1-nap', '2026-04-09T13:00:00+08:00', '2026-04-09T14:30:00+08:00'),
      record('d1-night', '2026-04-09T20:00:00+08:00', '2026-04-10T07:00:00+08:00'),
      record('d2-nap', '2026-04-10T13:00:00+08:00', '2026-04-10T15:00:00+08:00'),
      record('d2-night', '2026-04-10T20:00:00+08:00', '2026-04-11T08:00:00+08:00'),
      record('d3-nap', '2026-04-11T13:00:00+08:00', '2026-04-11T14:30:00+08:00'),
    ],
    {
      startDate: '2026-04-09',
      endDate: '2026-04-11',
      nowMs: new Date('2026-04-11T15:30:00+08:00').getTime(),
    },
  )

  assert.deepEqual(
    cycles.map((c) => ({ date: c.date, total: c.totalMinutes, incomplete: c.isIncomplete })),
    [
      { date: '2026-04-09', total: 750, incomplete: false },
      { date: '2026-04-10', total: 840, incomplete: false },
      { date: '2026-04-11', total: 90, incomplete: true },
    ],
  )

  const summary = summarizeSleepCycleDays(cycles)
  assert.equal(summary.activeDays, 3)
  assert.equal(summary.completedDays, 2)
  assert.equal(summary.averageTotalMinutes, 795)
  assert.equal(summary.peakDay?.date, '2026-04-10')
  assert.equal(summary.hasIncomplete, true)
  assert.equal(summary.hasOngoingNight, false)
})

test('ongoing overnight sleep marks its bedtime cycle day incomplete and keeps it out of averages', () => {
  const cycles = buildSleepCycleDays(
    [
      record('d1-night', '2026-04-09T20:00:00+08:00', '2026-04-10T07:00:00+08:00'),
      record('d2-night', '2026-04-10T20:00:00+08:00', null),
    ],
    {
      startDate: '2026-04-09',
      endDate: '2026-04-11',
      nowMs: new Date('2026-04-11T04:00:00+08:00').getTime(),
    },
  )

  const ongoingDay = cycles.find((c) => c.date === '2026-04-10')
  assert.equal(ongoingDay.nightMinutes, 480)
  assert.equal(ongoingDay.isNightOngoing, true)
  assert.equal(ongoingDay.isIncomplete, true)

  const summary = summarizeSleepCycleDays(cycles)
  assert.equal(summary.completedDays, 1)
  assert.equal(summary.averageTotalMinutes, 660)
  assert.equal(summary.hasOngoingNight, true)
})

test('buildSleepTrend returns natural days, nights, and cycle days together', () => {
  const trend = buildSleepTrend(
    [record('a', '2026-04-10T20:00:00+08:00', '2026-04-11T08:00:00+08:00')],
    {
      startDate: '2026-04-10',
      endDate: '2026-04-11',
      nowMs: new Date('2026-04-12T12:00:00+08:00').getTime(),
    },
  )

  assert.equal(trend.days.length, 2)
  assert.equal(trend.nights.length, 1)
  assert.equal(trend.cycles.length, 2)
  assert.equal(trend.cycles[0].totalMinutes, 720)
  assert.equal(trend.cycles[1].totalMinutes, 0)
})

test('a night recorded twice is only counted once', () => {
  const cycles = buildSleepCycleDays(
    [
      record('night', '2026-04-10T21:00:00+08:00', '2026-04-11T07:00:00+08:00'),
      record('night-duplicate', '2026-04-10T21:00:00+08:00', '2026-04-11T07:00:00+08:00'),
      record('nap', '2026-04-11T13:00:00+08:00', '2026-04-11T14:00:00+08:00'),
    ],
    {
      startDate: '2026-04-10',
      endDate: '2026-04-11',
      nowMs: new Date('2026-04-12T12:00:00+08:00').getTime(),
    },
  )

  assert.equal(cycles[0].nightMinutes, 600)
  assert.equal(cycles[0].nightSegmentCount, 1)
  assert.equal(cycles[0].totalMinutes, 600)

  const trend = buildSleepTrend(
    [
      record('night', '2026-04-10T21:00:00+08:00', '2026-04-11T07:00:00+08:00'),
      record('night-duplicate', '2026-04-10T21:00:00+08:00', '2026-04-11T07:00:00+08:00'),
    ],
    {
      startDate: '2026-04-10',
      endDate: '2026-04-11',
      nowMs: new Date('2026-04-12T12:00:00+08:00').getTime(),
    },
  )

  // 自然日口径同样只算一次
  assert.equal(trend.days.find((day) => day.date === '2026-04-10').totalMinutes, 180)
  assert.equal(trend.days.find((day) => day.date === '2026-04-11').totalMinutes, 420)
  assert.equal(trend.nights[0].totalMinutes, 600)
})

test('a forgotten end overlapping the real night does not double count the overlap', () => {
  const cycles = buildSleepCycleDays(
    [
      record('forgotten', '2026-04-10T20:00:00+08:00', null),
      record('real-night', '2026-04-10T21:00:00+08:00', '2026-04-11T07:30:00+08:00'),
    ],
    {
      startDate: '2026-04-10',
      endDate: '2026-04-11',
      nowMs: new Date('2026-04-11T09:40:00+08:00').getTime(),
    },
  )

  // 20:00 → 09:40 一共 13 小时 40 分，重叠部分只算一次
  assert.equal(cycles[0].nightMinutes, 820)
  assert.equal(cycles[0].nightSegmentCount, 1)
  assert.equal(cycles[0].isNightOngoing, true)
  assert.equal(cycles[0].isIncomplete, true)
})

test('a single record longer than 24 hours is treated as dirty data', () => {
  const trend = buildSleepTrend(
    [
      record('missed-end', '2026-04-10T08:00:00+08:00', '2026-04-11T09:00:00+08:00'),
      record('real-night', '2026-04-10T21:00:00+08:00', '2026-04-11T07:00:00+08:00'),
    ],
    {
      startDate: '2026-04-10',
      endDate: '2026-04-11',
      nowMs: new Date('2026-04-12T12:00:00+08:00').getTime(),
    },
  )

  assert.equal(trend.cycles[0].nightMinutes, 600)
  assert.equal(trend.nights[0].totalMinutes, 600)
  assert.equal(trend.cycles[0].totalMinutes, 600)
})

test('a cycle day never reports more than 24 hours of sleep', () => {
  const cycles = buildSleepCycleDays(
    [
      record('long-night', '2026-04-10T20:00:00+08:00', '2026-04-11T19:00:00+08:00'),
      record('nap', '2026-04-10T13:00:00+08:00', '2026-04-10T15:00:00+08:00'),
    ],
    {
      startDate: '2026-04-10',
      endDate: '2026-04-11',
      nowMs: new Date('2026-04-12T12:00:00+08:00').getTime(),
    },
  )

  assert.equal(cycles[0].nightMinutes, 1380)
  assert.equal(cycles[0].daytimeMinutes, 60)
  assert.equal(cycles[0].totalMinutes, 1440)
})
