import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { validateUrl } from '../lib/url-validation.ts'
import { validateCronExpression, cronMatchesDate } from '../lib/cron-parser.ts'
import { eventWindowEvaluator } from '../lib/reminder-evaluators/event-window.ts'

test('validateUrl blocks IPv6 loopback, ULA, link-local, IPv4-mapped private, and internal hostnames', () => {
  const blockedUrls = [
    'http://[::1]/webhook',
    'http://[::]/webhook',
    'http://[0:0:0:0:0:0:0:1]/webhook',
    'http://[fe80::1]/webhook',
    'http://[fc00::1]/webhook',
    'http://[fd12:3456::1]/webhook',
    'http://[::ffff:127.0.0.1]/webhook',
    'http://[::ffff:7f00:1]/webhook',
    'http://[::ffff:169.254.169.254]/latest/meta-data/',
    'http://[::ffff:a9fe:a9fe]/latest/meta-data/',
    'http://[::ffff:10.0.0.1]/internal',
    'http://0.0.0.0/webhook',
    'http://100.64.0.1/webhook',
    'http://127.0.0.1:3000/api',
    'http://192.168.1.10/hook',
    'http://172.16.0.5/hook',
    'http://localhost./hook',
    'http://api.localhost/hook',
    'http://printer.local/hook',
    'http://metadata.google.internal/hook',
    'http://host.docker.internal:8080/hook',
    'ftp://example.com/file',
  ]

  for (const url of blockedUrls) {
    const result = validateUrl(url)
    assert.equal(result.valid, false, `Expected URL to be blocked: ${url}`)
  }

  const allowedUrls = [
    'https://hooks.example.com/baby-feed',
    'http://1.1.1.1/webhook',
    'https://[::ffff:8.8.8.8]/hook',
  ]

  for (const url of allowedUrls) {
    const result = validateUrl(url)
    assert.equal(result.valid, true, `Expected URL to be allowed: ${url}`)
  }
})

test('validateCronExpression rejects malformed, out-of-range, and every-minute crons', () => {
  assert.equal(validateCronExpression('0 9 * * *'), null)
  assert.equal(validateCronExpression('*/15 8-20 * * 1-5'), null)
  assert.equal(validateCronExpression('30 21 * * 0,7'), null)

  assert.notEqual(validateCronExpression('* * * * *'), null)
  assert.notEqual(validateCronExpression('*/1 * * * *'), null)
  assert.notEqual(validateCronExpression('0-59 * * * *'), null)
  assert.notEqual(validateCronExpression('*/0 * * * *'), null)
  assert.notEqual(validateCronExpression('60 9 * * *'), null)
  assert.notEqual(validateCronExpression('0 24 * * *'), null)
  assert.notEqual(validateCronExpression('0 9 32 * *'), null)
  assert.notEqual(validateCronExpression('0 9 * 13 *'), null)
  assert.notEqual(validateCronExpression('0 9 * * 8'), null)
  assert.notEqual(validateCronExpression('10-5 9 * * *'), null)
  assert.notEqual(validateCronExpression('0 9 * *'), null)
})

test('cronMatchesDate clamps oversized ranges safely without hanging', () => {
  const started = Date.now()
  const matched = cronMatchesDate('0-99999999 8 * * *', new Date('2026-08-10T08:15:00.000Z'))
  assert.equal(matched, true)
  assert.ok(Date.now() - started < 500, 'cronMatchesDate should clamp ranges instead of looping millions of times')
})

test('eventWindowEvaluator respects advanceMinutes without refiring the same slot', async () => {
  const anchorTime = '2026-08-10T00:00:00.000Z'
  const baseRule = {
    id: 'rule-1',
    userId: 'user-1',
    babyId: 'baby-1',
    name: '测体温提醒',
    triggerType: 'event_window',
    triggerConfig: JSON.stringify({
      anchorTime,
      windowHours: 6,
      repeatIntervalMinutes: 60,
    }),
    advanceMinutes: 10,
    cooldownMinutes: 0,
    lastFiredAt: null,
    nextCheckAt: null,
    messageTemplate: null,
  }

  // At +45m with 10m advance -> effective +55m -> slot 0 -> should NOT fire yet
  const beforeSlot1 = await eventWindowEvaluator.evaluate(baseRule, new Date('2026-08-10T00:45:00.000Z'))
  assert.equal(beforeSlot1.shouldFire, false)
  assert.equal(beforeSlot1.nextCheckAt?.toISOString(), '2026-08-10T00:50:00.000Z')

  // At +50m with 10m advance -> effective +60m -> slot 1 -> should fire once
  const atSlot1 = await eventWindowEvaluator.evaluate(baseRule, new Date('2026-08-10T00:50:00.000Z'))
  assert.equal(atSlot1.shouldFire, true)
  assert.equal(atSlot1.fireKey, 'event-window:1')
  assert.equal(atSlot1.nextCheckAt?.toISOString(), '2026-08-10T01:50:00.000Z')

  // 5 minutes later (+55m), lastFiredAt = +50m -> lastSlot MUST also be 1 (not 0!), so should NOT refire
  const afterSlot1 = await eventWindowEvaluator.evaluate(
    { ...baseRule, lastFiredAt: new Date('2026-08-10T00:50:00.000Z') },
    new Date('2026-08-10T00:55:00.000Z'),
  )
  assert.equal(afterSlot1.shouldFire, false)
  assert.equal(afterSlot1.nextCheckAt?.toISOString(), '2026-08-10T01:50:00.000Z')

  // At +110m (01:50) -> slot 2 -> should fire again
  const atSlot2 = await eventWindowEvaluator.evaluate(
    { ...baseRule, lastFiredAt: new Date('2026-08-10T00:50:00.000Z') },
    new Date('2026-08-10T01:50:00.000Z'),
  )
  assert.equal(atSlot2.shouldFire, true)
  assert.equal(atSlot2.fireKey, 'event-window:2')

  // After window expires (+6h1m) -> should auto-disable
  const expired = await eventWindowEvaluator.evaluate(baseRule, new Date('2026-08-10T06:01:00.000Z'))
  assert.equal(expired.shouldFire, false)
  assert.equal(expired.disableRule, true)
})

test('scripts/migrate.mjs runs all migrations cleanly and is idempotent on a fresh SQLite DB', () => {
  const dir = mkdtempSync(join(tmpdir(), 'baby-feed-migrate-test-'))
  try {
    const dbPath = join(dir, 'test.db')
    const env = { ...process.env, DATABASE_URL: `file:${dbPath}` }

    const firstOut = execFileSync(process.execPath, ['scripts/migrate.mjs'], {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
    })
    assert.match(firstOut, /迁移完成/)

    const secondOut = execFileSync(process.execPath, ['scripts/migrate.mjs'], {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
    })
    assert.match(secondOut, /数据库已是最新，无需迁移/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
