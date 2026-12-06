import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildBreastDailyRows,
  formatBreastDayLabel,
  formatBreastDuration,
  formatBreastSessions,
  summarizeBreastDaily,
} from '../lib/breast-trend.ts'

function day(date, minutes, sessions) {
  return { date, totalBreastDuration: minutes, breastFeedingCount: sessions }
}

test('formatBreastDuration distinguishes zero from a short session', () => {
  assert.equal(formatBreastDuration(0), '无亲喂')
  assert.equal(formatBreastDuration(-12), '无亲喂')
  assert.equal(formatBreastDuration(null), '无亲喂')
  assert.equal(formatBreastDuration(undefined), '无亲喂')
  assert.equal(formatBreastDuration(Number.NaN), '无亲喂')
  assert.equal(formatBreastDuration(8), '8分钟')
  assert.equal(formatBreastDuration(59.4), '59分钟')
})

test('formatBreastDuration keeps hours and leftover minutes', () => {
  assert.equal(formatBreastDuration(60), '1小时')
  assert.equal(formatBreastDuration(125), '2小时5分')
  assert.equal(formatBreastDuration(121), '2小时1分')
})

test('formatBreastSessions avoids a bare zero', () => {
  assert.equal(formatBreastSessions(0), '无记录')
  assert.equal(formatBreastSessions(-1), '无记录')
  assert.equal(formatBreastSessions(null), '无记录')
  assert.equal(formatBreastSessions(3), '3次')
})

test('formatBreastDayLabel trims the year and leading zeros', () => {
  assert.equal(formatBreastDayLabel('2026-03-09'), '3/9')
  assert.equal(formatBreastDayLabel('2026-12-31'), '12/31')
  assert.equal(formatBreastDayLabel('2026-03'), '2026-03')
  assert.equal(formatBreastDayLabel(''), '')
})

test('buildBreastDailyRows reports per-day duration and session text', () => {
  const rows = buildBreastDailyRows([
    day('2026-11-30', 42.6, 3),
    day('2026-12-01', 0, 0),
    day('2026-12-02', 65, 2),
  ])

  assert.equal(rows.length, 3)
  assert.deepEqual(
    rows.map((row) => [row.label, row.minutes, row.sessions, row.hasRecord]),
    [
      ['11/30', 43, 3, true],
      ['12/1', 0, 0, false],
      ['12/2', 65, 2, true],
    ],
  )
  assert.equal(rows[0].durationText, '43分钟')
  assert.equal(rows[0].sessionsText, '3次')
  assert.equal(rows[0].tooltipText, '43分钟（3次）')
  assert.equal(rows[1].durationText, '无亲喂')
  assert.equal(rows[1].sessionsText, '无记录')
  assert.equal(rows[1].tooltipText, '无亲喂')
  assert.equal(rows[2].durationText, '1小时5分')
})

test('buildBreastDailyRows treats sessions without duration as recorded', () => {
  const rows = buildBreastDailyRows([day('2026-12-03', 0, 2)])
  assert.equal(rows[0].hasRecord, true)
  assert.equal(rows[0].durationText, '无亲喂')
  assert.equal(rows[0].sessionsText, '2次')
})

test('buildBreastDailyRows tolerates empty and missing input', () => {
  assert.deepEqual(buildBreastDailyRows([]), [])
  assert.deepEqual(buildBreastDailyRows(null), [])
  assert.deepEqual(buildBreastDailyRows(undefined), [])
})

test('summarizeBreastDaily averages only over days with records', () => {
  const rows = buildBreastDailyRows([
    day('2026-11-30', 30, 2),
    day('2026-12-01', 0, 0),
    day('2026-12-02', 90, 4),
    day('2026-12-03', 60, 1),
  ])
  const summary = summarizeBreastDaily(rows)

  assert.equal(summary.totalMinutes, 180)
  assert.equal(summary.totalSessions, 7)
  assert.equal(summary.activeDays, 3)
  assert.equal(summary.averageMinutes, 60)
  assert.equal(summary.peakMinutes, 90)
  assert.equal(summary.peakDate, '2026-12-02')
  assert.equal(summary.peakLabel, '12/2')
  assert.equal(summary.hasRecord, true)
})

test('summarizeBreastDaily keeps the first peak when values tie', () => {
  const rows = buildBreastDailyRows([
    day('2026-12-01', 40, 1),
    day('2026-12-02', 40, 2),
  ])
  const summary = summarizeBreastDaily(rows)
  assert.equal(summary.peakDate, '2026-12-01')
  assert.equal(summary.totalSessions, 3)
})

test('summarizeBreastDaily reports an empty state for a silent week', () => {
  const summary = summarizeBreastDaily(buildBreastDailyRows([
    day('2026-11-30', 0, 0),
    day('2026-12-01', 0, 0),
  ]))

  assert.equal(summary.totalMinutes, 0)
  assert.equal(summary.totalSessions, 0)
  assert.equal(summary.activeDays, 0)
  assert.equal(summary.averageMinutes, 0)
  assert.equal(summary.peakMinutes, 0)
  assert.equal(summary.peakDate, null)
  assert.equal(summary.peakLabel, null)
  assert.equal(summary.hasRecord, false)
})

test('summarizeBreastDaily handles missing rows', () => {
  const summary = summarizeBreastDaily(null)
  assert.equal(summary.totalMinutes, 0)
  assert.equal(summary.hasRecord, false)
})
