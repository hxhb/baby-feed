import test from 'node:test'
import assert from 'node:assert/strict'

import {
  formatBeijingDateTimeLabel,
  extractDateStr,
  calculateBeijingAge,
  formatDurationChinese,
} from '../lib/time.ts'

test('Beijing date-time labels include the full year', () => {
  assert.equal(
    formatBeijingDateTimeLabel('2026-08-10T06:30:00.000Z'),
    '2026年8月10日 周一 14:30',
  )
})

test('Beijing date-time labels use the Beijing calendar year at UTC year boundaries', () => {
  assert.equal(
    formatBeijingDateTimeLabel('2025-12-31T16:30:00.000Z'),
    '2026年1月1日 周四 00:30',
  )
})

test('extractDateStr converts UTC ISO timestamps into Beijing calendar dates', () => {
  assert.equal(extractDateStr('2026-08-10'), '2026-08-10')
  assert.equal(extractDateStr('2026-08-10T16:00:00.000Z'), '2026-08-11')
  assert.equal(extractDateStr('2026-08-10T15:59:59.999Z'), '2026-08-10')
  assert.equal(extractDateStr('2025-12-31T16:30:00.000Z'), '2026-01-01')
})

test('calculateBeijingAge calculates months and days purely by Beijing calendar date', () => {
  assert.equal(calculateBeijingAge('2026-08-10', '2026-08-10'), '第1天')
  assert.equal(calculateBeijingAge('2026-08-01', '2026-08-10'), '第10天')
  assert.equal(calculateBeijingAge('2026-01-15', '2026-03-15'), '2月0天 · 第60天')
  assert.equal(calculateBeijingAge('2026-01-31T16:00:00.000Z', '2026-03-01'), '1月0天 · 第29天')
})

test('formatDurationChinese formats compact and full Chinese durations consistently', () => {
  assert.equal(formatDurationChinese(0), '0分钟')
  assert.equal(formatDurationChinese(0, true), '0分')
  assert.equal(formatDurationChinese(45), '45分钟')
  assert.equal(formatDurationChinese(45, true), '45分')
  assert.equal(formatDurationChinese(120), '2小时')
  assert.equal(formatDurationChinese(120, true), '2时')
  assert.equal(formatDurationChinese(135), '2小时15分')
  assert.equal(formatDurationChinese(135, true), '2时15分')
})
