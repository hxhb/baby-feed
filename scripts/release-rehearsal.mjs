import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import Database from 'better-sqlite3'
import { buildStatsRangeAggregation } from '../lib/daily-metrics.ts'
import { exportBaby, restoreSnapshot } from './release-snapshot.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const migrations = join(root, 'prisma/migrations')
const range = { startDateStr: '2026-07-01', endDateStr: '2026-07-03', todayStr: '2026-07-03' }
const timestamp = '2026-07-01T16:00:00.000Z'
const growthMigrations = [
  '20261222010000_growth_calendar',
  '20261222020000_age_guidance_checkups',
  '20261222030000_growth_visits',
]

function run(script, cwd, source, ...args) {
  execFileSync(process.execPath, [join(root, 'scripts', script), ...args], {
    cwd, env: { DATABASE_URL: `file:${source}` }, stdio: 'pipe',
  })
}

function seed(db, families) {
  const babies = []
  const user = db.prepare('INSERT INTO User(id,name,updatedAt) VALUES (?,?,?)')
  const baby = db.prepare('INSERT INTO Baby(id,name,birthDate,gender,createdBy,updatedAt) VALUES (?,?,?,?,?,?)')
  const member = db.prepare('INSERT INTO BabyMember(id,babyId,userId,role,updatedAt) VALUES (?,?,?,?,?)')
  const feeding = db.prepare(`INSERT INTO FeedingRecord(id,babyId,type,startTime,formulaAmount,adGiven,notes,updatedAt)
    VALUES (?,?,'FORMULA',?,?,1,'private-note',?)`)
  const health = db.prepare(`INSERT INTO HealthRecord(id,babyId,type,recordedAt,sleepStartTime,sleepEndTime,
    vaccineName,vitaminDGiven,updatedAt) VALUES (?,?,?,?,?,?,?,?,?)`)
  db.transaction(() => {
    for (let index = 0; index < families; index++) {
      const owner = `owner-${index}`
      const partner = `partner-${index}`
      for (const id of [owner, partner]) user.run(id, id, timestamp)
      for (const role of ['EDITOR', 'VIEWER']) {
        const id = `baby-${babies.length}`
        const amount = 100 + babies.length
        babies.push({ id, owner, partner, role, amount })
        baby.run(id, id, '2025-01-01T00:00:00.000Z', 'MALE', owner, timestamp)
        member.run(`${id}-owner`, id, owner, 'OWNER', timestamp)
        member.run(`${id}-partner`, id, partner, role, timestamp)
        feeding.run(`${id}-milk`, id, timestamp, amount, timestamp)
        health.run(`${id}-sleep`, id, 'SLEEP', timestamp, '2026-07-01T13:00:00.000Z',
          '2026-07-01T22:00:00.000Z', null, null, timestamp)
        health.run(`${id}-shot`, id, 'VACCINE', timestamp, null, null, '乙肝', null, timestamp)
        health.run(`${id}-vitamin`, id, 'AD_VITAMIN', '2026-07-02T16:00:00.000Z', null, null, null, 1, timestamp)
      }
    }
  })()
  return babies
}

function capture(db, columns) {
  const tables = columns ?? db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all().map(({ name }) => [name, db.pragma(`table_info("${name}")`).map(field => `"${field.name}"`).join(',')])
  const rows = tables.map(([table, fields]) => db.prepare(`SELECT ${fields} FROM "${table}" ORDER BY ${fields}`).all())
  return { tables, rows }
}

function recover(work, source, stage, expected) {
  const backup = join(work, `${stage}.db`)
  run('backup.mjs', root, source, backup)
  const destination = restoreSnapshot(backup, join(work, stage))
  const db = new Database(destination, { readonly: true })
  try {
    assert.deepEqual(capture(db), expected)
  } finally {
    db.close()
  }
  return destination
}

function prepare(work, source, families) {
  const names = readdirSync(migrations, { withFileTypes: true }).filter(entry => entry.isDirectory())
    .map(entry => entry.name).sort()
  assert.equal(names.length, 29)
  assert.deepEqual(names.slice(26), growthMigrations)
  const baseline = join(work, 'prisma/migrations')
  mkdirSync(baseline, { recursive: true })
  for (const name of names.slice(0, 26)) cpSync(join(migrations, name), join(baseline, name), { recursive: true })
  run('migrate.mjs', work, source)
  const db = new Database(source)
  try {
    assert.equal(db.pragma('journal_mode = WAL', { simple: true }), 'wal')
    db.pragma('wal_autocheckpoint = 0')
    const babies = seed(db, families)
    assert(statSync(source + '-wal').size > 0)
    const before = capture(db)
    assert.equal(db.prepare('SELECT count(*) AS total FROM _prisma_migrations').get().total, 26)
    recover(work, source, 'before', before)
    for (const baby of babies) {
      const feeding = db.prepare('SELECT * FROM FeedingRecord WHERE babyId = ?').all(baby.id)
        .map(row => ({ ...row, adGiven: row.adGiven === 1 }))
      const health = db.prepare('SELECT * FROM HealthRecord WHERE babyId = ?').all(baby.id)
        .map(row => ({ ...row, adGiven: row.adGiven === 1, vitaminDGiven: row.vitaminDGiven === 1 }))
      baby.stats = buildStatsRangeAggregation(feeding, health, range)
      assert.equal(baby.stats.lastDays[1].totalFormulaAmount, baby.amount)
      assert.equal(baby.stats.lastDays[1].nightFeedingCount, 1)
      assert.equal(baby.stats.lastDays[1].adGiven, true)
      assert.equal(baby.stats.lastDays[2].vitaminDGiven, true)
      assert.equal(baby.stats.sleepCycleTrend[1].nightMinutes, 540)
    }
    run('migrate.mjs', root, source)
    const after = capture(db, before.tables)
    const ledger = before.tables.findIndex(([name]) => name === '_prisma_migrations')
    assert.equal(after.rows[ledger].length, 29)
    after.rows[ledger] = after.rows[ledger].filter(row => names.slice(0, 26).includes(row.migration_name))
    assert.deepEqual(after, before)
    assert.equal(db.prepare(`SELECT count(*) AS total FROM BabyMember
      WHERE growthBooking=0 AND growthDue=0 AND monthAlert=0 AND checkupAlert=0 AND followupAlert=0`).get().total, families * 4)
    assert.equal(db.pragma('foreign_key_check').length, 0)
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
    return babies
  } finally {
    db.close()
  }
}

function checkExports(work, restored, babies) {
  for (const baby of babies) {
    const path = join(work, `${baby.id}.json`)
    assert.deepEqual(exportBaby(restored, baby.id, path), { feeding: 1, health: 3 })
    assert.equal(statSync(path).mode & 0o777, 0o600)
    const content = readFileSync(path, 'utf8')
    assert(!content.includes('private-note') && !content.includes('baby-') && !content.includes('owner-'))
    const { feeding, health } = JSON.parse(content)
    assert.equal(feeding[0].formulaAmount, baby.amount)
    assert.deepEqual(health.map(row => row.type), ['VACCINE', 'SLEEP', 'AD_VITAMIN'])
    assert.equal(health[0].vaccineDoseNumber, null)
  }
}

async function exercise(work, source, babies) {
  process.env.DATABASE_URL = `file:${source}`
  process.env.GROWTH_ALERTS_ENABLED = 'true'
  delete process.env.GROWTH_PILOT_BABY_IDS
  const requests = []
  globalThis.fetch = async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) })
    return new Response(null, { status: 204 })
  }
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith('@/')) specifier = pathToFileURL(join(root, specifier.slice(2))).href
      if (/^(?:\.{1,2}\/|file:)/.test(specifier) && !specifier.endsWith('.ts')) specifier += '.ts'
      return nextResolve(specifier, context)
    },
  })
  const { prisma } = await import('../lib/prisma.ts')
  try {
    const { requireBabyAccess } = await import('../lib/baby-access.ts')
    const { getBabyStatsReport } = await import('../lib/stats-service.ts')
    const { dispatchGrowthAlerts } = await import('../lib/growth-dispatch.ts')
    const { reminderReport } = await import('../lib/growth-service.ts')
    const { growthEvents } = await import('../lib/growth-event.ts')
    const { processWebhookDeliveries } = await import('../lib/webhook-runner.ts')
    const now = new Date()
    const scheduledAt = new Date(now.getTime() + 30 * 60_000)
    const recipients = new Set()
    const started = performance.now()
    await Promise.all(babies.map(async (baby, index) => {
      const other = babies[(index + 2) % babies.length]
      assert.equal((await requireBabyAccess(other.owner, baby.id)).status, 404)
      assert.equal((await requireBabyAccess(baby.partner, baby.id, 'EDITOR')).ok, baby.role === 'EDITOR')
      assert((await requireBabyAccess(baby.owner, baby.id, 'OWNER')).ok)
      const report = await getBabyStatsReport(baby.id, range)
      for (const key of Object.keys(baby.stats)) assert.deepEqual(report[key], baby.stats[key])
      assert.equal(report.vaccineRecords[0].vaccineDoseNumber, null)
      await prisma.memo.create({ data: {
        id: `memo-${index}`, babyId: baby.id, title: '预约', scheduledAt,
        growthLinks: { create: { itemKey: 'optional:EV71:1', babyId: baby.id } },
      } })
      const users = baby.role === 'EDITOR' ? [baby.owner, baby.partner] : [baby.owner]
      for (const userId of users) {
        recipients.add(`${userId}:${baby.id}`)
        await prisma.babyMember.update({ where: { babyId_userId: { babyId: baby.id, userId } }, data: { growthBooking: true } })
      }
      if (baby.role === 'EDITOR') {
        for (const userId of users) {
          await prisma.webhookEndpoint.create({ data: {
            userId, url: `https://example.invalid/${userId}`, secret: '', events: '["reminder.fired"]',
          } })
        }
      }
    }))
    const concurrentMs = Math.round(performance.now() - started)
    const dispatchStart = performance.now()
    await Promise.all([dispatchGrowthAlerts(now), dispatchGrowthAlerts(now)])
    await dispatchGrowthAlerts(now)
    const deadline = performance.now() + 30_000
    while (await prisma.webhookDelivery.count({ where: { status: { in: ['PENDING', 'PROCESSING'] } } })) {
      assert(performance.now() < deadline, '投递未完成')
      await delay(20)
    }
    const dispatchMs = Math.round(performance.now() - dispatchStart)
    assert.equal(await prisma.webhookEvent.count(), recipients.size)
    assert.equal(await prisma.webhookDelivery.count({ where: { status: 'SUCCESS', attemptNumber: 1 } }), recipients.size)
    assert.equal(await prisma.webhookDelivery.count(), recipients.size)
    for (const { url, body } of requests) {
      assert.equal(url, `https://example.invalid/${body.userId}`)
      assert(recipients.delete(`${body.userId}:${body.data.babyId}`))
    }
    assert.equal(recipients.size, 0)
    const { id, partner } = babies[0]
    await prisma.memo.update({ where: { id: 'memo-0' }, data: { scheduledAt: new Date(now.getTime() + 20 * 60_000) } })
    const plan = await reminderReport(prisma, id, partner, now)
    const [eventId] = growthEvents(plan, partner, now).keys()
    assert(eventId)
    const endpoint = await prisma.webhookEndpoint.findFirstOrThrow({ where: { userId: partner } })
    await prisma.webhookEvent.create({ data: {
      id: eventId, userId: partner, type: 'reminder.fired', summary: '预约',
      payload: JSON.stringify({ userId: partner, type: 'reminder.fired', data: { babyId: id, ruleId: eventId, triggerType: 'growth' } }),
      deliveries: { create: { endpointId: endpoint.id } },
    } })
    const queuedTypes = ['feeding.created', 'health.updated', 'memo.deleted']
    for (const type of queuedTypes) {
      await prisma.webhookEvent.create({ data: {
        id: `queued-${type}`, userId: partner, type, summary: type,
        payload: JSON.stringify({ userId: partner, type, data: { babyId: id } }),
        deliveries: { create: { endpointId: endpoint.id } },
      } })
    }
    await prisma.babyMember.delete({ where: { babyId_userId: { babyId: id, userId: partner } } })
    assert.equal((await requireBabyAccess(partner, id)).status, 404)
    assert.equal((await processWebhookDeliveries()).processed, 1 + queuedTypes.length)
    assert.equal(await prisma.webhookDelivery.count({ where: { eventId, status: 'CANCELLED' } }), 1)
    assert.equal(await prisma.webhookDelivery.count({ where: { userId: partner, status: 'CANCELLED' } }), 1 + queuedTypes.length)
    assert.equal(requests.length, babies.length * 1.5)
    return { concurrentMs, dispatchMs, deliveries: requests.length, revoked: 1, cancelled: 1 + queuedTypes.length }
  } finally {
    await prisma.$disconnect()
  }
}

function checkLegacyWrite(source, babyId) {
  const db = new Database(source)
  try {
    db.prepare("UPDATE HealthRecord SET vaccineProduct='HepB' WHERE babyId=? AND type='VACCINE'").run(babyId)
    const links = db.prepare('SELECT * FROM GrowthMemoLink WHERE babyId=?')
    const before = links.all(babyId)
    assert.equal(before.length, 1)
    const edit = db.prepare("UPDATE HealthRecord SET notes='legacy edit' WHERE babyId=? AND type='VACCINE'")
    assert.equal(edit.run(babyId).changes, 1)
    const shot = db.prepare("SELECT vaccineProduct, notes FROM HealthRecord WHERE babyId=? AND type='VACCINE'").get(babyId)
    assert.deepEqual(shot, { vaccineProduct: 'HepB', notes: 'legacy edit' })
    assert.deepEqual(links.all(babyId), before)
  } finally {
    db.close()
  }
}

async function main() {
  const families = Number(process.argv[2] ?? 20)
  assert(Number.isInteger(families) && families >= 2 && families <= 100 && process.argv.length <= 3)
  process.umask(0o077)
  const work = mkdtempSync(join(tmpdir(), 'baby-feed-release-'))
  const source = join(work, 'synthetic.db')
  try {
    const babies = prepare(work, source, families)
    const result = await exercise(work, source, babies)
    checkLegacyWrite(source, babies[0].id)
    const db = new Database(source, { readonly: true })
    try {
      const restored = recover(work, source, 'after', capture(db))
      checkExports(work, restored, babies)
    } finally {
      db.close()
    }
    console.log(JSON.stringify({ families, babies: babies.length, migrations: [26, 29], restores: 2, exports: babies.length, ...result }))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

await main()
