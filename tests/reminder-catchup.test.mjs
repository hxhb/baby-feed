import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_REMINDER_CATCHUP_MINUTES,
  getReminderCatchUpWindowMinutes,
  isStaleReminderBacklog,
} from '../lib/reminder-core.ts'

test('catch-up window defaults to one hour and treats 0 as unlimited', () => {
  assert.equal(DEFAULT_REMINDER_CATCHUP_MINUTES, 60)
  assert.equal(getReminderCatchUpWindowMinutes(''), DEFAULT_REMINDER_CATCHUP_MINUTES)
  assert.equal(getReminderCatchUpWindowMinutes('abc'), DEFAULT_REMINDER_CATCHUP_MINUTES)
  assert.equal(getReminderCatchUpWindowMinutes('15'), 15)
  assert.equal(getReminderCatchUpWindowMinutes(' 30 '), 30)
  assert.equal(getReminderCatchUpWindowMinutes('0'), 0)
  assert.equal(getReminderCatchUpWindowMinutes('-3'), 0)
  assert.equal(getReminderCatchUpWindowMinutes('999999'), 7 * 24 * 60)
})

test('only rules left behind by downtime count as stale backlog', () => {
  const now = new Date('2026-12-07T10:00:00.000Z')
  const minutesAgo = minutes => new Date(now.getTime() - minutes * 60_000)

  assert.equal(isStaleReminderBacklog(null, now, 60), false)
  assert.equal(isStaleReminderBacklog(minutesAgo(59), now, 60), false)
  assert.equal(isStaleReminderBacklog(minutesAgo(61), now, 60), true)
  assert.equal(isStaleReminderBacklog(minutesAgo(4 * 24 * 60), now, 60), true)
  assert.equal(isStaleReminderBacklog(minutesAgo(4 * 24 * 60), now, 0), false)
  assert.equal(isStaleReminderBacklog(new Date(now.getTime() + 60_000), now, 60), false)
})

test('deferral to an active-window opening is not treated as backlog', () => {
  const now = new Date('2026-12-07T01:00:00.000Z')
  const windowJustOpened = new Date(now.getTime() - 30_000)
  assert.equal(isStaleReminderBacklog(windowJustOpened, now, 60), false)
})
