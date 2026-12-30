import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { NextRequest } from 'next/server.js'
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'
import { PrismaClient } from '../app/generated/prisma/client.ts'
import { getBeijingDateStartMs } from '../lib/beijing-date.ts'
import { changedVisitReadings } from '../lib/checkups.ts'

const prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: ':memory:' }) })
const stubs = {
  prisma: 'export const prisma = globalThis.checkupTestDb',
  auth: 'export const auth = async request => ({ user: { id: request.headers.get("x-test-member") } })',
  'webhook-runner': 'export const attemptWebhookDelivery = () => { throw new Error("Unexpected delivery") }',
  'next/cache': 'export const revalidatePath = () => {}',
}
globalThis.checkupTestDb = prisma
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const name = specifier.replace(/^(@\/lib\/|\.\/)/, '').replace(/\.ts$/, '')
    if (Object.hasOwn(stubs, name)) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[name])}` }
    if (specifier === 'next/server') return nextResolve('next/server.js', context)
    if (specifier.startsWith('@/')) specifier = new URL(`../${specifier.slice(2)}`, import.meta.url).href
    if ((specifier.startsWith('file:') || specifier.startsWith('./')) && !/\.\w+$/.test(specifier)) specifier += '.ts'
    return nextResolve(specifier, context)
  },
})
after(async () => {
  hooks.deregister()
  delete globalThis.checkupTestDb
  await prisma.$disconnect()
})

const checkups = await import('../app/api/checkups/route.ts')
const milestones = await import('../app/api/milestones/route.ts')
const health = await import('../app/api/health/[id]/route.ts')
const { validateHealthInput } = await import('../lib/validation.ts')

test('睡眠写入允许未结束或恰好一天，拒绝零时长、倒序和超过一天', () => {
  const validate = sleepEndTime => validateHealthInput({
    type: 'SLEEP', sleepStartTime: '2026-12-01T22:00:00+08:00', sleepEndTime,
  }).valid
  assert.equal(validate(null), true)
  assert.equal(validate('2026-12-02T14:00:00Z'), true)
  assert.equal(validate('2026-12-02T14:00:00.001Z'), false)
  assert.equal(validate('2026-12-01T14:00:00Z'), false)
  assert.equal(validate('2026-12-01T13:00:00Z'), false)
})
const babyId = 'cbabytest0000000000000000'
const owner = 'owner-test'
const editor = 'editor-test'
const key = 'full'
const origin = 'http://localhost:3000'
process.env.NEXTAUTH_URL = origin
function request(path, body, userId = owner) {
  return new NextRequest(`${origin}/api/${path}?babyId=${babyId}`, {
    method: body ? 'PUT' : 'GET',
    headers: { origin, 'content-type': 'application/json', 'x-test-member': userId },
    body: body ? JSON.stringify(body) : undefined,
  })
}
const report = async () => (await checkups.GET(request('checkups'))).json()
const save = (body, userId) => checkups.PUT(request('checkups', { key, ...body }, userId))
const editHealth = (id, body, userId) => health.PUT(request(`health/${id}`, body, userId), { params: Promise.resolve({ id }) })

assert.equal((await prisma.$queryRawUnsafe('PRAGMA database_list'))[0].file, '')
for (const folder of readdirSync('prisma/migrations').sort().filter(name => /^\d/.test(name))) {
  const sql = readFileSync(`prisma/migrations/${folder}/migration.sql`, 'utf8')
  for (const statement of sql.replace(/^--.*$/gm, '').split(';').filter(sql => sql.trim())) {
    await prisma.$executeRawUnsafe(statement)
  }
}
await prisma.user.createMany({ data: [owner, editor].map(id => ({ id, name: `private-${id}` })) })
await prisma.baby.create({ data: {
  id: babyId, createdBy: owner, birthDate: new Date('2020-01-01'), name: '宝宝', gender: 'MALE',
  members: { create: [{ userId: owner, role: 'OWNER', relationLabel: '爸爸' }, { userId: editor, role: 'EDITOR' }] },
} })

test('发育观察按原版本编辑和删除，家庭只显示关系而非账户标识', async () => {
  const create = { action: 'save', date: '2020-03-12', skill: 'roll', description: '首次观察' }
  const { id } = await (await milestones.PUT(request('milestones', create))).json()
  const observations = async () => (await (await milestones.GET(request('milestones'))).json()).records
  const [first] = await observations()
  assert.equal(first.updatedByLabel, '爸爸')
  assert.equal(first.updatedBy, undefined)
  const old = { id, expectedUpdatedAt: first.updatedAt }
  assert.equal((await milestones.PUT(request('milestones', { ...create, ...old, description: '另一位家长补充' }, editor))).status, 200)
  assert.equal((await milestones.PUT(request('milestones', { ...create, ...old }))).status, 409)
  assert.equal((await milestones.PUT(request('milestones', { action: 'remove', ...old }))).status, 409)
  const [latest] = await observations()
  assert.equal(latest.description, '另一位家长补充')
  assert.equal((await milestones.PUT(request('milestones', { action: 'remove', id, expectedUpdatedAt: latest.updatedAt }))).status, 200)
})

test('医嘱并发创建、修改和清空：冲突后可合并，旧客户端仍可部分更新', async () => {
  assert.equal((await report()).profileRecorded, false)
  const initial = { action: 'note', expectedUpdatedAt: null, questions: '喂养' }
  assert.equal((await save(initial)).status, 200)
  assert.equal((await save({ ...initial, questions: '睡眠' }, editor)).status, 409)
  const [note] = (await report()).notes
  assert.equal(note.updatedByLabel, '爸爸')
  assert.equal(note.questions, '喂养')
  assert.doesNotMatch(JSON.stringify(note), /owner-test|private-|updatedBy"/)
  const followup = { action: 'note', expectedUpdatedAt: note.updatedAt, followup: '2027-01-10' }
  assert.equal((await save(followup, editor)).status, 200)
  assert.equal((await save({ action: 'note', expectedUpdatedAt: note.updatedAt, questions: null })).status, 409)
  const [latest] = (await report()).notes
  assert.notEqual(latest.updatedAt, note.updatedAt)
  assert.match(latest.updatedByLabel, /^家庭成员 \d+$/)
  assert.equal((await save({ action: 'note', expectedUpdatedAt: latest.updatedAt, questions: null })).status, 200)
  assert.equal((await save({ action: 'note', advice: '记录睡眠' }, editor)).status, 200)
  const [merged] = (await report()).notes
  assert.equal(merged.questions, null)
  assert.equal(merged.followup, followup.followup)
  assert.equal(merged.advice, '记录睡眠')
  assert.equal((await save({ ...initial, expectedUpdatedAt: '2025-02-30' })).status, 400)
  assert.equal((await save({ action: 'note', expectedUpdatedAt: merged.updatedAt, advice: merged.advice })).status, 200)
  assert.deepEqual((await report()).notes[0], merged)
})

test('到访写入与健康编辑共享重排和事件，重复提交不产生新事件', async () => {
  const rule = await prisma.reminderRule.create({ data: {
    babyId, userId: owner, name: '复测', notifyTitle: '复测', triggerType: 'interval',
    triggerConfig: JSON.stringify({ sourceType: 'health', filterCondition: { type: ['WEIGHT'] }, intervalMinutes: 99999999 }),
  } })
  const visit = { action: 'visit', date: '2020-01-29', weight: 4, height: 54, headCircumference: 36 }
  const events = () => prisma.webhookEvent.findMany({ where: { userId: owner }, orderBy: { createdAt: 'asc' } })
  assert.equal((await save(visit)).status, 200)
  const created = await events()
  assert.equal(created.length, 3)
  assert.ok(created.every(event => event.type === 'health.created'))
  assert.equal((await prisma.webhookEvent.count()), 6)
  assert.ok(created.some(event => JSON.parse(event.payload).data.headCircumference === 36))
  const original = (await report()).nodes.find(node => node.visitKey === key).visit
  assert.equal((await save(visit, editor)).status, 200)
  assert.deepEqual((await report()).nodes.find(node => node.visitKey === key).visit, original)
  assert.equal((await events()).length, 3)
  const date = '2020-01-30'
  assert.equal((await save({ action: 'visit', date, headCircumference: 37 }, editor)).status, 200)
  const updated = (await events()).slice(3)
  assert.equal(updated.length, 3)
  assert.ok(updated.every(event => event.type === 'health.updated'))
  assert.deepEqual(updated.map(event => JSON.parse(event.payload).data.changes.headCircumference).filter(Boolean), [{ old: 36, new: 37 }])
  const records = await prisma.healthRecord.findMany({ where: { babyId } })
  assert.ok(records.every(row => row.recordedAt.getTime() === getBeijingDateStartMs(date)))
  const reminder = await prisma.reminderRule.findUniqueOrThrow({ where: { id: rule.id } })
  assert.equal(reminder.nextCheckAt.getTime(), getBeijingDateStartMs(date) + 99999999 * 60000)
  for (const row of records.filter(row => row.type !== 'CUSTOM')) {
    const edit = body => health.PUT(request(`health/${row.id}`, body), { params: Promise.resolve({ id: row.id }) })
    assert.equal((await edit({ recordedAt: '2020-01-29T00:00:00+08:00' })).status, 409)
    assert.equal((await edit({ recordedAt: row.recordedAt.toISOString() })).status, 200)
    assert.equal((await edit({ notes: '已核对' })).status, 200)
    assert.equal((await edit({ notes: '已核对' })).status, 200)
  }
  assert.equal((await events()).length, 8)
  assert.equal((await report()).nodes.find(node => node.visitKey === key).visit.updatedByLabel, '爸爸')
  const beforeRollback = await prisma.reminderRule.findUniqueOrThrow({ where: { id: rule.id } })
  await prisma.$executeRawUnsafe(`CREATE TRIGGER fail_visit BEFORE UPDATE ON CheckupRecord BEGIN SELECT RAISE(ABORT, 'rollback'); END`)
  assert.equal((await save({ action: 'visit', date: '2020-01-31' })).status, 500)
  assert.equal((await events()).length, 8)
  assert.ok((await prisma.healthRecord.findMany({ where: { babyId } })).every(row => row.recordedAt.getTime() === getBeijingDateStartMs(date)))
  assert.deepEqual(await prisma.reminderRule.findUniqueOrThrow({ where: { id: rule.id } }), beforeRollback)
  await prisma.$executeRawUnsafe('DROP TRIGGER fail_visit')
  assert.equal((await save({ action: 'visit', date: null })).status, 200)
  assert.equal(await prisma.healthRecord.count(), 3)
  assert.equal((await events()).length, 8)
})

test('只提交改动的测量，改日不会回写打开表单时的旧体重', async () => {
  const initial = { weight: '4', height: '54', headCircumference: '36' }
  assert.deepEqual(changedVisitReadings(initial, { weight: '4.0', height: '', headCircumference: '36' }), {})
  assert.deepEqual(changedVisitReadings(initial, { ...initial, height: '55' }), { height: 55 })
  const visit = { action: 'visit', key: 'month:3', date: '2020-04-01', weight: 4, height: 54, expectedUpdatedAt: null }
  assert.equal((await save(visit)).status, 200)
  assert.equal((await save(visit, editor)).status, 409)
  const readVisit = async () => (await report()).nodes.find(node => node.visitKey === visit.key).visit
  const original = await readVisit()
  const weight = await prisma.healthRecord.findFirstOrThrow({ where: { babyId, visitKey: visit.key, type: 'WEIGHT' } })
  const dateOnly = { action: 'visit', key: visit.key, date: '2020-04-02', ...changedVisitReadings(initial, initial) }
  assert.equal((await editHealth(weight.id, { weight: 4.5, expectedUpdatedAt: weight.updatedAt.toISOString() }, editor)).status, 200)
  assert.equal((await editHealth(weight.id, { weight: 4, expectedUpdatedAt: weight.updatedAt.toISOString() })).status, 409)
  assert.equal((await editHealth(weight.id, { weight: 4, expectedUpdatedAt: null })).status, 400)
  const updated = await readVisit()
  assert.notEqual(original.updatedAt, updated.updatedAt)
  assert.equal((await save({ ...dateOnly, expectedUpdatedAt: original.updatedAt })).status, 409)
  assert.equal((await save({ ...dateOnly, date: null, expectedUpdatedAt: original.updatedAt })).status, 409)
  assert.equal((await save({ ...dateOnly, expectedUpdatedAt: updated.updatedAt })).status, 200)
  const moved = await prisma.healthRecord.findUniqueOrThrow({ where: { id: weight.id } })
  assert.equal(moved.weight, 4.5)
  assert.equal(moved.recordedAt.getTime(), getBeijingDateStartMs(dateOnly.date))
  assert.equal((await save({ ...dateOnly, date: '2020-04-03' })).status, 200)
  assert.equal((await prisma.healthRecord.findUniqueOrThrow({ where: { id: weight.id } })).weight, 4.5)
  const beforeDelete = await readVisit()
  const height = await prisma.healthRecord.findFirstOrThrow({ where: { babyId, visitKey: visit.key, type: 'HEIGHT' } })
  const deleted = await health.DELETE(new NextRequest(`${origin}/api/health/${height.id}?babyId=${babyId}`, {
    method: 'DELETE', headers: { origin, 'x-test-member': editor },
  }), { params: Promise.resolve({ id: height.id }) })
  assert.equal(deleted.status, 200)
  assert.equal((await save({ ...dateOnly, expectedUpdatedAt: beforeDelete.updatedAt, height: 54 })).status, 409)
  assert.equal(await prisma.healthRecord.count({ where: { id: height.id } }), 0)
})

test('撤销到访后保留的测量仍按自身版本检查，冲突时整笔回滚', async () => {
  const getReading = async type => (await report()).readings.find(row => row.visitKey === key && row.type === type)
  const versions = { weight: (await getReading('WEIGHT')).updatedAt, height: (await getReading('HEIGHT')).updatedAt }
  const draft = { action: 'visit', date: '2020-01-31', expectedUpdatedAt: null, expectedReadingUpdatedAt: versions, weight: 4.1 }
  const height = await prisma.healthRecord.findFirstOrThrow({ where: { babyId, visitKey: key, type: 'HEIGHT' } })
  assert.equal((await editHealth(height.id, { height: 55 }, editor)).status, 200)
  const count = await prisma.webhookEvent.count()
  assert.equal((await save(draft)).status, 409)
  assert.equal(await prisma.webhookEvent.count(), count)
  assert.equal((await getReading('WEIGHT')).weight, 4)
  assert.equal((await getReading('WEIGHT')).updatedAt, versions.weight)
  assert.equal((await report()).nodes.find(node => node.visitKey === key).visit, null)
  assert.equal((await save({ ...draft, expectedReadingUpdatedAt: { height: null } })).status, 409)
  assert.equal((await save({ ...draft, expectedReadingUpdatedAt: { height: 'invalid' } })).status, 400)
  assert.equal((await save({ ...draft, expectedReadingUpdatedAt: { other: null } })).status, 400)
  const fresh = { ...versions, height: (await getReading('HEIGHT')).updatedAt }
  assert.equal((await save({ ...draft, expectedReadingUpdatedAt: fresh })).status, 200)
  assert.equal((await getReading('HEIGHT')).height, 55)
  assert.equal((await getReading('WEIGHT')).weight, 4.1)
})

test('检查结果创建、部分更新与撤销按版本比对，旧客户端可省略版本', async () => {
  const item = { action: 'result', key: 'growth:full', date: '2020-01-29', expectedUpdatedAt: null, resultValue: '正常' }
  const readResult = async () => (await report()).nodes.flatMap(node => node.items).find(row => row.itemKey === item.key).result
  assert.equal((await save(item)).status, 200)
  assert.equal((await save(item, editor)).status, 409)
  const first = await readResult()
  const update = { action: 'result', key: item.key, date: '2020-01-30', expectedUpdatedAt: first.updatedAt }
  assert.equal((await save(update, editor)).status, 200)
  assert.equal((await save({ ...update, resultValue: '异常' })).status, 409)
  assert.equal((await save({ ...update, date: null })).status, 409)
  const latest = await readResult()
  assert.equal(latest.resultValue, '正常')
  assert.equal(latest.date, update.date)
  assert.notEqual(latest.updatedAt, first.updatedAt)
  assert.equal((await save({ ...update, expectedUpdatedAt: latest.updatedAt, date: null })).status, 200)
  assert.equal(await readResult(), null)
  assert.equal((await save({ ...item, expectedUpdatedAt: undefined })).status, 200)
  assert.equal((await save({ ...update, date: null, expectedUpdatedAt: undefined })).status, 200)
  assert.equal(await readResult(), null)
})

test('旧疫苗的 SQLite 版本允许等价时间格式，核实后旧版本不能覆盖', async () => {
  const timestamp = '2020-01-02T00:00:00.000Z'
  const versions = [timestamp, timestamp.replace('Z', '+00:00'), '2020-01-02 00:00:00', Date.parse(timestamp)]
  for (const [index, version] of versions.entries()) {
    const id = `clegacyshot${String(index).padStart(14, '0')}`
    await prisma.$executeRaw`INSERT INTO HealthRecord(id, babyId, type, recordedAt, updatedAt, vaccineName)
      VALUES (${id}, ${babyId}, 'VACCINE', ${timestamp}, ${version}, '乙肝')`
    const body = { expectedUpdatedAt: timestamp, vaccineProduct: 'HepB', vaccineKind: 'routine' }
    assert.equal((await editHealth(id, body)).status, 400)
    const update = { ...body, vaccineDoseNumber: 1, vaccineTotalDoses: 3 }
    assert.equal((await editHealth(id, update)).status, 200)
    assert.equal((await editHealth(id, update, editor)).status, 409)
    const row = await prisma.healthRecord.findUniqueOrThrow({ where: { id } })
    assert.equal(row.vaccineName, '乙肝')
    assert.equal(row.vaccineProduct, 'HepB')
    assert.equal(row.recordedAt.toISOString(), timestamp)
  }
})

test('取消计时不能删除已结束或被修改的睡眠', async () => {
  const start = new Date('2026-01-01T14:00:00.000Z')
  const { id } = await prisma.healthRecord.create({ data: {
    type: 'SLEEP', babyId, sleepStartTime: start, recordedAt: start, createdBy: owner,
  } })
  const cancel = expected => health.DELETE(new NextRequest(
    `${origin}/api/health/${id}?babyId=${babyId}&expectedOngoingStart=${expected}`,
    { method: 'DELETE', headers: { origin, 'x-test-member': owner } },
  ), { params: Promise.resolve({ id }) })
  assert.equal((await cancel('')).status, 400)
  assert.equal((await cancel(`${start.toISOString()}&expectOpen=invalid`)).status, 400)
  assert.equal((await cancel(`${start.toISOString()}&expectOpen=true&expectOpen=false`)).status, 400)
  assert.equal((await cancel('2026-01-01T13:00:00.000Z&expectOpen=true')).status, 409)
  assert.equal((await cancel('2026-01-01T13:00:00.000Z')).status, 409)
  const close = () => {
    const update = request(`health/${id}`, { sleepEndTime: '2026-01-01T22:00:00Z' }, editor)
    update.nextUrl.searchParams.set('expectOpen', 'true')
    return health.PUT(update, { params: Promise.resolve({ id }) })
  }
  assert.equal((await close()).status, 200)
  assert.equal((await close()).status, 409)
  assert.equal((await cancel(start.toISOString())).status, 409)
  await prisma.healthRecord.update({ where: { id }, data: { sleepEndTime: null } })
  assert.equal((await cancel(start.toISOString())).status, 200)
  assert.equal(await prisma.healthRecord.findUnique({ where: { id } }), null)
})
