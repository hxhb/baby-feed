import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { parseCheckupWrite } from '../lib/checkups.ts'
import { buildStatsRangeAggregation, summarizeVisitMetrics } from '../lib/daily-metrics.ts'
import { observations } from '../lib/milestones.ts'
import { vaccinePlan } from '../lib/vaccine-plan.ts'
import { optionalPlan } from '../lib/optional-vaccines.ts'
import { growthAlerts } from '../lib/growth-alerts.ts'
import { monthAnchor, shiftBeijingDate } from '../lib/beijing-date.ts'

const birth = '2026-01-01'
const today = '2026-12-22'
const dose = (code, date, number = 1) => ({ id: `${code}${number}`, vaccineProduct: code, vaccineName: code, recordedAt: date, vaccineDoseNumber: number })
const optional = (code, shots = [], date = today, choices = []) =>
  optionalPlan(vaccinePlan(birth, date, shots), choices).find(row => row.code === code)

test('迁移允许同日普通测量，儿保同项目只写一次', () => {
  const db = new Database(':memory:')
  db.exec(`CREATE TABLE Baby(id TEXT PRIMARY KEY); CREATE TABLE BabyMember(id TEXT PRIMARY KEY);
    CREATE TABLE HealthRecord(babyId TEXT,type TEXT,weight REAL); CREATE TABLE CheckupItemResult(itemKey TEXT);
    INSERT INTO HealthRecord VALUES('baby','WEIGHT',6),('baby','WEIGHT',7);`)
  db.exec(readFileSync('prisma/migrations/20261222030000_growth_visits/migration.sql', 'utf8'))
  const save = db.prepare(`INSERT INTO HealthRecord(babyId,type,weight,visitKey) VALUES('baby','WEIGHT',?,'month:6')
    ON CONFLICT(babyId,visitKey,type) DO UPDATE SET weight=excluded.weight`)
  save.run(8)
  save.run(8.2)
  assert.deepEqual(db.prepare('SELECT weight FROM HealthRecord ORDER BY weight').pluck().all(), [6, 7, 8.2])
  db.close()
  assert.equal(parseCheckupWrite({ action: 'visit', key: 'full', date: today, headCircumference: -1 }), null)
  assert.equal(parseCheckupWrite({ action: 'result', key: 'blood:6-8', date: today, pending: true, resultValue: '12' }), null)
})

test('就诊摘要复用完整醒来日、夜奶和亲喂，不按缺失日补零', () => {
  const aggregate = buildStatsRangeAggregation([
    { type: 'BREAST_MILK', leftBreastDuration: 12, startTime: '2026-12-21T03:30:00+08:00' },
    { type: 'FORMULA', formulaAmount: 80, startTime: '2026-12-21T14:30:00+08:00' },
    { type: 'SOLID_FOOD', startTime: '2026-12-21T22:00:00+08:00' },
  ], [
    { id: 'sleep', type: 'SLEEP', recordedAt: '2026-12-20T21:00:00+08:00', sleepStartTime: '2026-12-20T21:00:00+08:00', sleepEndTime: '2026-12-21T06:00:00+08:00' },
    ...[8, 0, 7].map((weight, index) => ({ id: `${index}`, type: 'WEIGHT', weight, recordedAt: `2026-12-21T${[12, 13, 11][index]}:00:00+08:00` })),
  ], { startDateStr: '2026-12-16', endDateStr: today, todayStr: today })
  const metrics = summarizeVisitMetrics(aggregate)
  assert.equal(metrics.feedingDays, 1)
  assert.equal(metrics.milkMl, 80)
  assert.equal(metrics.nursingCount, 1)
  assert.equal(metrics.nightCount, 1)
  assert.equal(metrics.sleepMinutes, 540)
  assert.equal(aggregate.lastDays.at(-2).weight, 8)
  assert.equal(summarizeVisitMetrics({ lastDays: [], sleepCycleTrend: [] }).milkMl, null)
})

test('复查提醒与到访独立且不包含私人内容', () => {
  const report = { age: { months: 11 }, membership: { followupAlert: true }, items: [],
    followups: [{ visitKey: 'month:6', followup: today, advice: '私人建议' }] }
  const now = new Date(`${today}T09:30:00+08:00`)
  const events = growthAlerts(report, now)
  assert.equal(events.size, 1)
  assert.doesNotMatch(JSON.stringify([...events]), /私人建议/)
  assert.equal(growthAlerts({ ...report, followups: [] }, now).size, 0)
})

test('补录、删除和生日更正只保留最早有效首次', () => {
  const rows = [{ id: 'late', skill: 'move', date: '2026-10-01' }, { id: 'early', skill: 'move', date: '2026-09-01' }]
  assert.equal(observations(birth, today, rows).find(row => row.first).age.months, 8)
  assert.equal(observations(birth, today, rows.slice(0, 1))[0].first, true)
  assert.equal(observations('2026-09-02', today, rows).find(row => row.first).id, 'late')
  assert.deepEqual(observations(birth, today, []), [])
})

test('全国程序不推断地方增补，自选偏好保留事实', () => {
  const history = [dose('VarV', '2027-01-01')]
  assert.equal(optional('VarV', history, '2027-12-01').start, null)
  const paused = optional('VarV', history, '2027-12-01', [{ product: 'VarV', preference: '暂不考虑' }])
  assert.equal(paused.active, false)
  assert.equal(paused.evidence.length, 1)
  assert.equal(vaccinePlan(birth, today, []).items.find(item => item.itemKey === 'Polio:4').month, 48)
})

test('五价轮状和肺炎仅按已核实的产品及窗口提示', () => {
  const early = '2026-07-01'
  const young = (date, shots = []) => optionalPlan(vaccinePlan(early, date, shots), [])
  assert.equal(young(early).find(item => item.code === 'RV5').start, shiftBeijingDate(early, 42))
  assert.equal(young(shiftBeijingDate(early, 85)).find(item => item.code === 'RV5').start, null)
  const first = dose('RV5', shiftBeijingDate(early, 48))
  assert.equal(young(first.recordedAt, [first]).find(item => item.code === 'RV5').start, shiftBeijingDate(early, 76))
  assert.equal(optional('PCV13CRM').start, null)
  assert.equal(young(early).find(item => item.code === 'PCV13CRM').start, shiftBeijingDate(early, 42))
  assert.equal(young(early, [{ ...first, vaccineProduct: null, vaccineName: '肺炎疫苗' }]).find(item => item.code === 'PCV13CRM').start, null)
})

test('联合 Hib 不重复推算，灭活流感按季核实，EV71 使用实际日期', () => {
  const hib = optional('Hib', [dose('Penta', '2026-03-01')])
  assert.equal(hib.start, null)
  assert.equal(hib.evidence.length, 1)
  assert.equal(optional('Hib', [], monthAnchor(birth, 60)).start, null)
  assert.equal(optional('IIV').start, '2026-07-01')
  assert.equal(optional('IIV', [dose('IIV', '2026-09-01')]).start, null)
  assert.equal(optional('EV71', [dose('EV71', '2026-09-01')]).start, '2026-10-01')
  assert.equal(optional('EV71', [], monthAnchor(birth, 72)).start, null)
})
