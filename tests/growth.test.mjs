import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Database from 'better-sqlite3'
import { calendarAge, getBeijingDateStr, monthAnchor } from '../lib/beijing-date.ts'
import { vaccinePlan } from '../lib/vaccine-plan.ts'
import { rules, validateRules } from '../lib/vaccine-rules.ts'
import { growthAlerts } from '../lib/growth-alerts.ts'
import { growthEvents } from '../lib/growth-event.ts'
import { plannedSuggestions } from '../lib/vaccine-suggestions.ts'
import { completeGrowthBookings } from '../lib/growth-service.ts'

const birth = '2026-01-01'
const shot = (product, dose, date) => ({
  id: `${product}-${dose}`, vaccineName: product, vaccineProduct: product,
  vaccineDoseNumber: dose, recordedAt: typeof date === 'number' ? monthAnchor(birth, date) : date,
})
const penta = [2, 3, 4, 18].map((month, index) => shot('Penta', index + 1, month))
const plan = (shots, today = '2027-08-01', overrides = []) => vaccinePlan(birth, today, shots, overrides)
const goal = (report, key) => report.items.find(item => item.itemKey === key)

test('北京自然月使用原始生日，跨闰年和北京零点', () => {
  const age = calendarAge('2026-01-31', getBeijingDateStr('2026-02-27T16:00:00Z'))
  assert.equal(age.months, 1)
  assert.equal(age.next, '2026-03-31')
  assert.equal(calendarAge('2026-01-31', '2026-03-30').days, 30)
  assert.equal(monthAnchor('2024-02-29', 12), '2025-02-28')
  assert.equal(calendarAge('2027-01-01', birth), null)
  assert.equal(calendarAge('2026-02-31', '2026-04-01'), null)
})

test('规则发布拒绝冲突、缺来源、未审核与循环', () => {
  for (const patch of [{ reviewed: false }, { source: '' }, { depends: ['HepB'] }]) {
    assert.throws(() => validateRules([{ ...rules[0], ...patch }]))
  }
  assert.throws(() => validateRules([...rules, { ...rules[0] }]))
})

test('规则按队列切换与回退，目标键和医生安排独立', () => {
  const pack = [{ ...rules[0], bornUntil: '2025-12-31' }, { ...rules[0], version: 'test', bornFrom: birth }]
  const updated = vaccinePlan(birth, '2026-11-01', [], [{ itemKey: 'HepB:3', date: birth, reason: '核实' }], pack)
  assert.equal(updated.version, 'test')
  assert.equal(goal(updated, 'HepB:3').status, 'review')
  assert.equal(goal(updated, 'HepB:3').fact, null)
  assert.equal(vaccinePlan('2025-12-31', '2026-11-01', [], [], pack).version, plan([]).version)
  assert.equal(goal(plan([]), 'HepB:3').date, goal(updated, 'HepB:3').date)
})

test('常规节点及到龄日，流脑延迟不改变乙肝', () => {
  const report = plan([shot('MenA', 1, 7)], '2026-10-31')
  for (const [key, months] of Object.entries({
    HepB: [0, 1, 6], BCG: [0], Polio: [2, 3, 4, 48], DTaP: [2, 4, 6, 18, 72],
    MenA: [6, 9], MenAC: [36, 72], MMR: [8, 18], JE: [8], HepA: [18],
  })) assert.deepEqual(report.items.filter(item => item.itemKey.startsWith(`${key}:`)).map(item => item.month), months)
  assert.equal(goal(report, 'MenA:2').date, '2026-11-01')
  assert.equal(goal(report, 'MenA:2').status, 'upcoming')
  assert.equal(goal(plan([shot('MenA', 1, 7)], '2026-11-01'), 'MenA:2').status, 'check')
  assert.equal(goal(report, 'HepB:3').date, '2026-07-01')
  assert.equal(goal(plan([], '2030-01-01'), 'BCG:1').status, 'review')
})

test('五联乱序、四联更正、撤销与补录均按实际证据重算', () => {
  const report = plan(penta.slice(0, 3).reverse())
  assert.equal(goal(report, 'DTaP:3').fact.product, 'Penta')
  assert.equal(goal(report, 'Polio:4').month, 18)
  assert.deepEqual(report.history[0].components, ['DTaP', 'Polio', 'Hib'])
  assert.equal(goal(plan(penta), 'Polio:4').status, 'covered')
  assert.equal(goal(plan(penta), 'DTaP:5').month, 72)
  const mixed = plan([penta[0], shot('Quad', 2, 3), penta[2]])
  assert.equal(goal(mixed, 'Polio:2').status, 'review')
  assert.equal(goal(mixed, 'DTaP:3').status, 'covered')
  assert.equal(goal(plan(penta.slice(0, 2)), 'DTaP:3').fact, null)
  assert.equal(goal(plan([shot('Quad', 1, 3)]), 'DTaP:3').month, 5)
})

test('历史名称、缺针、重复、未来与未知产品不自动计入', () => {
  const old = { ...penta[0], vaccineProduct: null, vaccineName: '五联' }
  for (const rows of [[old], [penta[2]], [penta[0], penta[0]], [shot('Penta', 1, 25)], [{ ...old, vaccineName: '不详' }]]) {
    assert.equal(goal(plan(rows), 'DTaP:1').status, 'review')
  }
  const report = plan([shot('HepB', 1, 0), shot('BCG', 1, 0)])
  assert.equal(report.items.filter(item => item.fact).length, 2)
})

test('间隔前一天与当天、甲肝与乙脑分支、应急剂次', () => {
  for (const [date, allowed] of [['2026-01-28', false], ['2026-01-29', true]]) {
    assert.equal(!!goal(plan([shot('HepB', 1, 0), shot('HepB', 2, date)]), 'HepB:2').fact, allowed)
  }
  const report = plan([shot('JEI', 1, 8), shot('HepAI', 1, 18), { ...shot('MMR', 1, 6), vaccineKind: 'emergency' }], '2027-07-01')
  assert.equal(goal(report, 'MMR:1').fact, null)
  assert.equal(goal(report, 'JE:2').end, '2026-09-11')
  assert.equal(goal(report, 'JE:2').status, 'review')
  assert.equal(goal(report, 'HepA:2').date, '2028-01-01')
  assert.equal(goal(plan([shot('JEL', 1, 8)]), 'JE:2').month, 24)
  assert.equal(goal(plan([shot('HepAL', 1, 18)]), 'HepA:2'), undefined)
})

test('同一预约多项目去重，改期、已覆盖、退组均停止旧通知', () => {
  const now = new Date('2026-09-01T09:01:00+08:00')
  const memo = { id: 'visit', scheduledAt: '2026-09-01T09:45:00+08:00' }
  const report = { ...plan([], '2026-09-01'), membership: { growthBooking: true, growthDue: true } }
  const item = goal(report, 'MMR:1')
  assert.equal(growthAlerts(report, now).size, 1)
  report.items = [{ ...item, memo }, { ...item, memo }]
  assert.equal(growthAlerts(report, now).size, 1)
  memo.scheduledAt = '2026-09-02T09:45:00+08:00'
  assert.equal(growthAlerts(report, now).size, 0)
  report.items = [{ ...item, fact: penta[0] }]
  assert.equal(growthAlerts(report, now).size, 0)
  assert.equal(growthAlerts({ ...report, membership: null }, now).size, 0)
})

test('重试保持事件标识，改期和成员切换产生新标识', () => {
  const now = new Date('2026-09-01T09:01:00+08:00')
  const memo = { id: 'visit', scheduledAt: '2026-09-01T09:45:00+08:00' }
  const report = { babyId: 'baby', age: { months: 8 }, items: [{ memo }], membership: { growthBooking: true } }
  const key = user => [...growthEvents(report, user, now).keys()][0]
  const original = key('parent')
  assert.ok(original)
  assert.equal(key('parent'), original)
  assert.notEqual(key('other'), original)
  memo.scheduledAt = '2026-09-01T09:30:00+08:00'
  assert.notEqual(key('parent'), original)
  report.membership = null
  assert.equal(key('parent'), undefined)
})

test('五联快捷项跟随有效证据，已覆盖和待核实的项目不建议重复', () => {
  const records = penta.map(entry => ({ ...entry, vaccineTotalDoses: 4 }))
  assert.equal(plannedSuggestions(plan(records.slice(0, 3), '2027-07-01'))[0].nextDoseNumber, 4)
  assert.deepEqual(plannedSuggestions(plan(records)), [])
  assert.deepEqual(plannedSuggestions(plan([records[2]])), [])
})

test('未来时间不能充抵同日剂次，其他自费记录不阻断常规核对', () => {
  const report = vaccinePlan(birth, '2026-09-01', [
    shot('MMR', 1, '2026-09-01T16:00:00+08:00'),
    { ...shot(null, 1, 3), vaccineName: '肺炎疫苗' },
  ], [], rules, new Date('2026-09-01T08:00:00+08:00'))
  assert.equal(goal(report, 'MMR:1').status, 'review')
  assert.equal(goal(report, 'HepB:1').status, 'check')
})

test('旧待办只有全部目标都有事实才完成', async () => {
  const updates = []
  const records = penta.slice(0, 2)
  const memo = { id: 'old', babyId: 'baby', completed: false, scheduledAt: new Date() }
  const db = {
    growthMemoLink: { findFirst: async () => ({ memoId: memo.id }) },
    baby: { findUniqueOrThrow: async () => ({
      birthDate: new Date(birth), healthRecords: records, vaccineOverrides: [],
      growthLinks: ['DTaP:2', 'Polio:3'].map(itemKey => ({ memo, itemKey })),
    }) },
    memo: { updateMany: async update => updates.push(update) },
  }
  await completeGrowthBookings(db, 'baby', new Date('2026-07-01'))
  assert.equal(updates.length, 0)
  records.push(penta[2])
  await completeGrowthBookings(db, 'baby', new Date('2026-07-01'))
  assert.deepEqual(updates[0].where.id.in, ['old'])
})

test('增量迁移保留旧字段与默认值，冲突预约不能重复占用目标', () => {
  const db = new Database(':memory:')
  db.exec(`CREATE TABLE Baby(id TEXT PRIMARY KEY);
    CREATE TABLE Memo(id TEXT PRIMARY KEY);
    CREATE TABLE BabyMember(id TEXT PRIMARY KEY);
    CREATE TABLE HealthRecord(vaccineName TEXT);
    INSERT INTO Baby VALUES('baby');
    INSERT INTO Memo VALUES('first'),('second');
    INSERT INTO HealthRecord VALUES('五联');`)
  db.exec(readFileSync('prisma/migrations/20261222010000_growth_calendar/migration.sql', 'utf8'))
  db.exec("INSERT INTO HealthRecord(vaccineName) VALUES('乙肝')")
  assert.equal(db.prepare('SELECT count(*) FROM HealthRecord WHERE vaccineProduct IS NULL').pluck().get(), 2)
  db.exec("INSERT INTO GrowthMemoLink VALUES('baby','DTaP:3','first')")
  assert.throws(() => db.exec("INSERT INTO GrowthMemoLink VALUES('baby','DTaP:3','second')"))
  db.close()
})
