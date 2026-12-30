import test from 'node:test'
import assert from 'node:assert/strict'
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import { PrismaClient } from '../app/generated/prisma/client.ts'
import { DAY_MS, getBeijingDateStr } from '../lib/beijing-date.ts'
import { vaccinePlan } from '../lib/vaccine-plan.ts'
import { optionalPlan } from '../lib/optional-vaccines.ts'
import { vaccineAgenda } from '../lib/vaccine-agenda.ts'
import { completeGrowthBookings } from '../lib/growth-service.ts'
import { growthAlerts } from '../lib/growth-alerts.ts'
import { growthBabyLabel, growthEvents } from '../lib/growth-event.ts'
import { syncAutoVaccineReminders, syncUserVaccineReminders, vaccineReminderIsCurrent } from '../lib/reminder-auto-vaccine.ts'

const birth = '2026-06-20'
const today = '2026-12-26'
const record = { id: 'old', recordedAt: birth, vaccineName: '乙肝', vaccineProduct: 'BCG', vaccineDoseNumber: 1, vaccineTotalDoses: 3 }
const plan = rows => vaccinePlan(birth, today, rows)

test('冲突保留原值，补齐针次并明确修正产品或名称后才计入', () => {
  for (const shot of [record, { ...record, vaccineName: '乙肝疫苗（第一针）' }]) {
    const report = plan([shot])
    assert.equal(report.history[0].vaccineName, shot.vaccineName)
    assert.equal(report.history[0].vaccineProduct, 'BCG')
    assert.match(report.history[0].issue, /不一致/)
    assert.deepEqual(report.history[0].counted, [])
    assert.equal(report.items.some(item => item.fact), false)
  }
  const corrected = { ...record, vaccineProduct: 'HepB' }
  const missing = plan([{ ...corrected, vaccineDoseNumber: null, vaccineTotalDoses: null }])
  assert.match(missing.history[0].issue, /补录/)
  assert.equal(missing.items.some(item => item.fact), false)
  assert.equal(plan([corrected]).items.find(item => item.itemKey === 'HepB:1').fact.id, record.id)
  assert.equal(plan([{ ...record, vaccineName: '卡介苗', vaccineTotalDoses: 1 }]).items.find(item => item.itemKey === 'BCG:1').fact.id, record.id)
})

test('明确剂型冲突与宽泛名称分开处理', () => {
  for (const [vaccineProduct, vaccineName, conflict] of [
    ['IPV', '脊灰疫苗（口服）', true], ['IPV', '脊灰疫苗', false],
    ['MenAC', '流脑疫苗', false], ['MenAC', 'A群流脑疫苗', true],
    ['BCG', '重组乙型肝炎疫苗', true], ['EV71', '肺炎疫苗', true],
  ]) {
    assert.equal(plan([{ ...record, vaccineProduct, vaccineName }]).history[0].productConflict, conflict)
  }
})

test('自选与常规冲突均不自动完成，明确纠正后只完成对应待办', async () => {
  const shot = { ...record, vaccineProduct: 'EV71', recordedAt: today }
  const history = [shot]
  const updates = []
  const db = {
    growthMemoLink: { findFirst: async () => ({ memoId: 'optional' }) },
    baby: { findUniqueOrThrow: async () => ({
      birthDate: birth, healthRecords: history,
      growthLinks: ['HepB:1', 'optional:EV71:1'].map(itemKey => ({
        itemKey, memo: { id: itemKey, babyId: 'baby', completed: false, scheduledAt: new Date(today) },
      })),
    }) },
    memo: { updateMany: async update => updates.push(update.where.id.in) },
  }
  const optional = optionalPlan(plan(history), []).find(entry => entry.code === 'EV71')
  assert.equal(optional.ambiguous, true)
  assert.equal(optional.evidence.length, 0)
  await completeGrowthBookings(db, 'baby', new Date(today))
  assert.deepEqual(updates, [])
  shot.vaccineName = '手足口病疫苗（EV71）'
  await completeGrowthBookings(db, 'baby', new Date(today))
  assert.deepEqual(updates, [['optional:EV71:1']])
})

test('医嘱日合并核对，参考日、未完成家庭待办、已接种和关闭开关不重复提醒', () => {
  const overrides = ['MenA:1', 'HepB:1'].map(itemKey => ({ itemKey, date: today, reason: '私人医嘱' }))
  const report = date => {
    const base = vaccinePlan(birth, date, [], overrides)
    return { ...base, babyId: 'baby', membership: { growthDue: true, growthBooking: true, role: 'VIEWER' },
      items: base.items.filter(item => overrides.some(entry => entry.itemKey === item.itemKey)) }
  }
  const at = date => new Date(`${date}T09:12:00+08:00`)
  assert.equal(growthAlerts(report('2026-12-20'), at('2026-12-20')).size, 0)
  const current = report(today)
  const now = at(today)
  const alerts = growthAlerts(current, now)
  assert.equal(alerts.size, 1)
  assert.match(alerts.get(`doctor:${today}`), /医生.*核对/)
  assert.doesNotMatch(alerts.get(`doctor:${today}`), /私人医嘱/)
  assert.equal(growthAlerts(current, new Date(`${today}T10:00:00+08:00`)).size, 0)
  assert.equal(growthAlerts(current, new Date(`${today}T10:05:00+08:00`), { ignoreTimeWindow: true }).has(`doctor:${today}`), true)
  assert.equal(growthAlerts({ ...current, membership: { growthDue: false } }, now).size, 0)
  assert.notDeepEqual([...growthEvents(current, 'user', now).keys()], [...growthEvents({ ...current, babyId: 'other' }, 'user', now).keys()])
  assert.notEqual(growthBabyLabel('user', 'baby'), growthBabyLabel('user', 'other'))
  assert.notEqual(growthBabyLabel('user', 'baby'), growthBabyLabel('other', 'baby'))
  current.items[0].memo = { id: 'visit', scheduledAt: `${today}T09:30:00+08:00`, completed: false }
  current.items[1].fact = { id: 'done' }
  assert.deepEqual([...growthAlerts(current, now).keys()], [`booking:visit:${Date.parse(current.items[0].memo.scheduledAt)}`])
})

async function memoryDb(context) {
  const db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: 'file::memory:' }) })
  context.after(() => db.$disconnect())
  for (const statement of [
    'CREATE TABLE User(id TEXT PRIMARY KEY, reminderSettings TEXT, updatedAt DATETIME)',
    'CREATE TABLE Baby(id TEXT PRIMARY KEY)',
    'CREATE TABLE BabyMember(id TEXT PRIMARY KEY, babyId TEXT, userId TEXT, UNIQUE (babyId,userId))',
    'CREATE TABLE HealthRecord(id TEXT PRIMARY KEY, babyId TEXT, type TEXT, recordedAt DATETIME, vaccineName TEXT, vaccineDoseNumber INT, vaccineTotalDoses INT)',
    `CREATE TABLE ReminderRule(id TEXT PRIMARY KEY, userId TEXT, babyId TEXT, name TEXT, enabled BOOLEAN,
      triggerType TEXT, triggerConfig TEXT, activeSchedule TEXT, advanceMinutes INT, notifyTitle TEXT,
      notifyBody TEXT, sourceKey TEXT, startsAt DATETIME, expiresAt DATETIME, lastFiredAt DATETIME,
      nextCheckAt DATETIME, createdAt DATETIME, updatedAt DATETIME, UNIQUE (babyId,sourceKey))`,
    "INSERT INTO User(id) VALUES ('first'),('second')",
    "INSERT INTO Baby VALUES ('baby'),('other')",
    "INSERT INTO BabyMember VALUES ('one','baby','first'),('two','baby','second'),('three','other','first')",
  ]) await db.$executeRawUnsafe(statement)
  return db
}

test('测温关闭、删除和重开按成员隔离；改期重排，投递前复查接种快照', async context => {
  const db = await memoryDb(context)
  const now = new Date()
  const earlier = new Date(now.getTime() - DAY_MS)
  const configure = (userId, autoVaccineReminder, vaccineReminderDefaults) => db.$transaction(async tx => {
    const settings = JSON.stringify({ autoVaccineReminder, vaccineReminderDefaults })
    await tx.user.update({ where: { id: userId }, data: { reminderSettings: settings }, select: { id: true } })
    await syncUserVaccineReminders(tx, userId, settings, now)
  })
  const sync = recordedAtValues => syncAutoVaccineReminders({ db, userId: 'first', babyId: 'baby', recordedAtValues })
  const active = userId => db.reminderRule.findMany({ where: { userId, enabled: true } })
  await db.$executeRaw`INSERT INTO HealthRecord VALUES ('shot','baby','VACCINE',${earlier},'乙肝',1,3)`
  await configure('first', true)
  await configure('second', true)
  const [previous] = await active('first')
  const [other] = await active('second')
  assert.equal(await vaccineReminderIsCurrent(db, previous, now), true)
  assert.equal(await vaccineReminderIsCurrent(db, other, now), true)
  assert.notEqual(previous.sourceKey, other.sourceKey)
  const legacy = JSON.parse(previous.triggerConfig)
  delete legacy.snapshot
  const oldRule = { ...previous, expiresAt: null, triggerConfig: JSON.stringify(legacy) }
  assert.equal(await vaccineReminderIsCurrent(db, oldRule, now), true)
  assert.equal(await vaccineReminderIsCurrent(db, { ...oldRule, notifyBody: '不符' }, now), false)
  assert.equal(await vaccineReminderIsCurrent(db, oldRule, new Date(now.getTime() + 3 * DAY_MS)), false)
  await configure('first', false)
  assert.equal((await active('first')).length, 0)
  assert.equal(await vaccineReminderIsCurrent(db, previous, now), false)
  assert.equal((await active('second')).length, 1)
  await db.$executeRaw`DELETE FROM HealthRecord WHERE id = 'shot'`
  assert.equal(await vaccineReminderIsCurrent(db, other, now), false)
  await sync([earlier])
  await configure('first', true)
  assert.equal((await active()).length, 0)
  await db.$executeRaw`INSERT INTO HealthRecord VALUES ('new','baby','VACCINE',${earlier},'乙肝',1,3)`
  await sync([earlier])
  assert.equal(await vaccineReminderIsCurrent(db, previous, now), false)
  await db.$executeRaw`UPDATE HealthRecord SET recordedAt = ${now} WHERE id = 'new'`
  await sync([earlier, now])
  assert.equal((await active()).length, 2)
  const [current] = await active('first')
  assert.ok(current.sourceKey.endsWith(getBeijingDateStr(now)))
  assert.equal(await vaccineReminderIsCurrent(db, current, now), true)
  await configure('first', true, { repeatHours: 1, scheduleStart: '08:00' })
  assert.equal(await vaccineReminderIsCurrent(db, current, now), false)
  const [changed] = await active('first')
  assert.equal(JSON.parse(changed.triggerConfig).repeatIntervalMinutes, 60)
  assert.equal(await vaccineReminderIsCurrent(db, changed, now), true)
  const manual = await db.reminderRule.create({ data: {
    userId: 'first', babyId: 'baby', name: '疫苗后测体温 · 手动',
    enabled: true, triggerType: 'event_window', triggerConfig: JSON.stringify(legacy),
    notifyTitle: '手动提醒', advanceMinutes: 0,
  } })
  await configure('first', false)
  await sync([now])
  assert.deepEqual(await active('first'), [manual])
  await configure('first', true)
  await sync([now])
  assert.deepEqual(await db.reminderRule.findUnique({ where: { id: manual.id } }), manual)
  await db.$executeRaw`DELETE FROM BabyMember WHERE id = 'one'`
  assert.equal(await vaccineReminderIsCurrent(db, changed, now), false)
})

test('同日减毒活疫苗纳入 28 天间隔检查，延迟接种的预计剂次顺序递增，跨产品待办标记成分冲突', () => {
  const b = '2026-01-01'
  const t = '2026-09-01'
  const sameDayLive = vaccinePlan(b, t, [
    { id: 'mmr1', recordedAt: t, vaccineName: '麻腮风疫苗', vaccineProduct: 'MMR', vaccineDoseNumber: 1, vaccineTotalDoses: 2 },
  ])
  assert.equal(sameDayLive.items.find(item => item.itemKey === 'JE:1').status, 'review')

  const delayed = vaccinePlan(b, '2026-09-01', [
    { id: 'dtap1', recordedAt: '2026-08-01', vaccineName: '百白破', vaccineProduct: 'DTaP', vaccineDoseNumber: 1, vaccineTotalDoses: 5 },
  ])
  const d2 = delayed.items.find(item => item.itemKey === 'DTaP:2')
  const d3 = delayed.items.find(item => item.itemKey === 'DTaP:3')
  assert.ok(d3.date > d2.date)

  const agenda = vaccineAgenda([
    { id: 'a1', title: '接种脊灰灭活疫苗', scheduledAt: '2026-09-05T09:00:00+08:00', completed: false },
    { id: 'a2', title: '接种五联疫苗', scheduledAt: '2026-09-10T09:00:00+08:00', completed: false },
  ], [])
  assert.equal(agenda.every(row => row.conflict), true)
})
