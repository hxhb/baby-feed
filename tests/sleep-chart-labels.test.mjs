import test from 'node:test'
import assert from 'node:assert/strict'

import {
  formatSleepLabel,
  pickSleepLabelStyle,
  sleepBarSlotWidth,
  sleepLabelFontSize,
} from '../lib/sleep-chart-labels.ts'

test('slot width converts the measured chart width into per-bar space', () => {
  assert.equal(Math.round(sleepBarSlotWidth(402, 7) * 10) / 10, 48.6)
  assert.equal(Math.round(sleepBarSlotWidth(348, 7) * 10) / 10, 40.9)
  assert.equal(Math.round(sleepBarSlotWidth(402, 14) * 10) / 10, 24.3)
  assert.equal(sleepBarSlotWidth(0, 7), 0)
  assert.equal(sleepBarSlotWidth(402, 0), 0)
  assert.equal(sleepBarSlotWidth(Number.NaN, 7), 0)
})

test('bar labels degrade from 时/分 to decimal hours before disappearing', () => {
  assert.equal(pickSleepLabelStyle(110), 'short')
  assert.equal(pickSleepLabelStyle(47.7), 'short')
  assert.equal(pickSleepLabelStyle(34), 'short')
  assert.equal(pickSleepLabelStyle(33.9), 'decimal')
  assert.equal(pickSleepLabelStyle(24.3), 'decimal')
  assert.equal(pickSleepLabelStyle(22), 'decimal')
  assert.equal(pickSleepLabelStyle(20), 'decimal')
  assert.equal(pickSleepLabelStyle(17), 'decimal')
  assert.equal(pickSleepLabelStyle(16.9), 'hidden')
  assert.equal(pickSleepLabelStyle(0), 'hidden')
  assert.equal(pickSleepLabelStyle(Number.NaN), 'hidden')
})

test('时/分 labels keep the prefixed night and daytime values short', () => {
  assert.equal(formatSleepLabel(565, 'short'), '9时25')
  assert.equal(formatSleepLabel(540, 'short'), '9时')
  assert.equal(formatSleepLabel(45, 'short'), '45分')
  assert.equal(formatSleepLabel(0, 'short'), '')
  assert.equal(formatSleepLabel(-10, 'short'), '')
})

test('decimal labels stay additive so total equals night plus daytime', () => {
  assert.equal(formatSleepLabel(565, 'decimal'), '9.4')
  assert.equal(formatSleepLabel(115, 'decimal'), '1.9')
  assert.equal(formatSleepLabel(600, 'decimal'), '10.0')

  assert.equal(formatSleepLabel(660, 'decimal'), '11.0')
  assert.equal(formatSleepLabel(0, 'decimal'), '')
  assert.equal(formatSleepLabel(565, 'hidden'), '')
})

test('wider slots get a larger font, narrower ones stay compact', () => {
  assert.equal(sleepLabelFontSize('short', 110), 10.5)
  assert.equal(sleepLabelFontSize('short', 47.7), 9)
  assert.equal(sleepLabelFontSize('short', 40.9), 8.5)
  assert.equal(sleepLabelFontSize('decimal', 24), 8)
  assert.equal(sleepLabelFontSize('decimal', 20), 7.5)
  assert.equal(sleepLabelFontSize('hidden', 24), 9)
})
