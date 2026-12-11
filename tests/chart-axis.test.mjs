import test from 'node:test'
import assert from 'node:assert/strict'
import { pickAxisTicks } from '../lib/chart-axis.ts'

const week = ['12/5', '12/6', '12/7', '12/8', '12/9', '12/10', '12/11']

test('一周以内显示全部日期', () => {
  assert.deepEqual(pickAxisTicks(week), week)
})

test('长区间均匀抽稀并保留首尾', () => {
  const days = Array.from({ length: 30 }, (_, index) => String(index + 1))
  const ticks = pickAxisTicks(days)

  assert.equal(ticks.length, 7)
  assert.equal(ticks[0], '1')
  assert.equal(ticks[ticks.length - 1], '30')
  assert.equal(new Set(ticks).size, ticks.length)
})

test('8 天区间也包含最后一天', () => {
  const days = ['12/4', '12/5', '12/6', '12/7', '12/8', '12/9', '12/10', '12/11']
  const ticks = pickAxisTicks(days)

  assert.equal(ticks[0], '12/4')
  assert.equal(ticks[ticks.length - 1], '12/11')
})

test('空数据返回空刻度', () => {
  assert.deepEqual(pickAxisTicks([]), [])
})
