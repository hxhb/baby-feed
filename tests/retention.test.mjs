import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

import {
  DEFAULT_EPHEMERAL_RETENTION_DAYS,
  MAX_EPHEMERAL_RETENTION_DAYS,
  parseRetentionDays,
} from '../lib/retention-config.ts'

test('retention window parsing defaults to a week and treats 0 as keep-forever', () => {
  assert.equal(parseRetentionDays(undefined), DEFAULT_EPHEMERAL_RETENTION_DAYS)
  assert.equal(parseRetentionDays(''), DEFAULT_EPHEMERAL_RETENTION_DAYS)
  assert.equal(parseRetentionDays('abc'), DEFAULT_EPHEMERAL_RETENTION_DAYS)
  assert.equal(parseRetentionDays('7'), 7)
  assert.equal(parseRetentionDays(' 30 '), 30)
  assert.equal(parseRetentionDays('0'), 0)
  assert.equal(parseRetentionDays('-5'), 0)
  assert.equal(parseRetentionDays(String(MAX_EPHEMERAL_RETENTION_DAYS + 1)), MAX_EPHEMERAL_RETENTION_DAYS)
})

test('pruning removes only settled notification history', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'baby-feed-retention-'))
  t.after(async () => rm(directory, { recursive: true, force: true }))

  const databaseUrl = `file:${join(directory, 'test.db')}`
  const migration = spawnSync(process.execPath, ['scripts/migrate.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
  })
  assert.equal(migration.status, 0, `${migration.stdout}\n${migration.stderr}`)

  process.env.DATABASE_URL = databaseUrl
  const { prisma } = await import('../lib/prisma.ts')
  const { pruneEphemeralData } = await import('../lib/retention.ts')
  t.after(() => prisma.$disconnect())

  const now = new Date('2026-12-07T00:00:00.000Z')
  const old = new Date('2026-11-01T00:00:00.000Z')
  const recent = new Date('2026-12-06T00:00:00.000Z')

  const user = await prisma.user.create({ data: { name: 'Owner', email: 'owner@example.com' } })
  const baby = await prisma.baby.create({
    data: { name: '宝宝', birthDate: new Date('2026-01-01'), gender: 'MALE', createdBy: user.id },
  })
  const endpoint = await prisma.webhookEndpoint.create({
    data: { userId: user.id, url: 'https://example.com/hook', events: '["*"]', secret: 'secret' },
  })

  const eventPayload = JSON.stringify({ id: 'x', type: 'feeding.created', data: { babyId: baby.id } })
  const createEvent = (id, status, createdAt) => prisma.webhookEvent.create({
    data: { id, userId: user.id, type: 'feeding.created', payload: eventPayload, summary: 'test', status, createdAt },
  })
  const createDelivery = (id, eventId, status, createdAt) => prisma.webhookDelivery.create({
    data: { id, userId: user.id, eventId, endpointId: endpoint.id, status, createdAt },
  })

  await createEvent('evt-old-delivered', 'DELIVERED', old)
  await createDelivery('del-old-delivered', 'evt-old-delivered', 'SUCCESS', old)
  await createEvent('evt-new-delivered', 'DELIVERED', recent)
  await createDelivery('del-new-delivered', 'evt-new-delivered', 'SUCCESS', recent)
  await createEvent('evt-old-pending', 'PENDING', old)
  await createDelivery('del-old-pending', 'evt-old-pending', 'PENDING', old)
  await createEvent('evt-old-stuck', 'PENDING', old)

  const rule = await prisma.reminderRule.create({
    data: {
      userId: user.id,
      babyId: baby.id,
      name: '喂养提醒',
      triggerType: 'interval',
      triggerConfig: JSON.stringify({ sourceType: 'feeding', intervalMinutes: 180 }),
      notifyTitle: '该喂奶了',
    },
  })
  const createExecution = (id, status, createdAt) => prisma.reminderExecution.create({
    data: {
      id,
      ruleId: rule.id,
      userId: user.id,
      fireKey: `fire-${id}`,
      status,
      context: '{}',
      evaluatedAt: createdAt,
      createdAt,
    },
  })
  await createExecution('exec-old-dispatched', 'DISPATCHED', old)
  await createExecution('exec-old-claimed', 'CLAIMED', old)
  await createExecution('exec-new-dispatched', 'DISPATCHED', recent)

  const feeding = await prisma.feedingRecord.create({
    data: { babyId: baby.id, type: 'FORMULA', formulaAmount: 120, startTime: old, createdBy: user.id },
  })
  const memo = await prisma.memo.create({
    data: { babyId: baby.id, title: '体检', scheduledAt: old, createdBy: user.id },
  })

  const summary = await pruneEphemeralData({ retentionDays: 7, now })

  assert.equal(summary.enabled, true)
  assert.equal(summary.reminderExecutions, 1)
  assert.equal(summary.webhookDeliveries, 1)
  assert.equal(summary.webhookEvents, 2)

  assert.equal(await prisma.webhookEvent.findUnique({ where: { id: 'evt-old-delivered' } }), null)
  assert.equal(await prisma.webhookDelivery.findUnique({ where: { id: 'del-old-delivered' } }), null)
  assert.equal(await prisma.webhookEvent.findUnique({ where: { id: 'evt-old-stuck' } }), null)
  assert.ok(await prisma.webhookEvent.findUnique({ where: { id: 'evt-new-delivered' } }))
  assert.ok(await prisma.webhookEvent.findUnique({ where: { id: 'evt-old-pending' } }))
  assert.ok(await prisma.webhookDelivery.findUnique({ where: { id: 'del-old-pending' } }))

  assert.equal(await prisma.reminderExecution.findUnique({ where: { id: 'exec-old-dispatched' } }), null)
  assert.ok(await prisma.reminderExecution.findUnique({ where: { id: 'exec-old-claimed' } }))
  assert.ok(await prisma.reminderExecution.findUnique({ where: { id: 'exec-new-dispatched' } }))

  // Business data and configuration always survive.
  assert.ok(await prisma.feedingRecord.findUnique({ where: { id: feeding.id } }))
  assert.ok(await prisma.memo.findUnique({ where: { id: memo.id } }))
  assert.ok(await prisma.baby.findUnique({ where: { id: baby.id } }))
  assert.ok(await prisma.reminderRule.findUnique({ where: { id_userId: { id: rule.id, userId: user.id } } }))
  assert.ok(await prisma.webhookEndpoint.findUnique({ where: { id_userId: { id: endpoint.id, userId: user.id } } }))

  const disabled = await pruneEphemeralData({ retentionDays: 0, now })
  assert.equal(disabled.enabled, false)
  assert.equal(disabled.webhookEvents, 0)
  assert.ok(await prisma.webhookEvent.findUnique({ where: { id: 'evt-new-delivered' } }))
})

