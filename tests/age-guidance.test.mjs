import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Database from 'better-sqlite3'
import { guideForMonth, stages, validateGuides } from '../lib/age-guidance.ts'
import { checkupSchedule, parseCheckupWrite, validateCareDate, visitsForMonth } from '../lib/checkups.ts'
import { buildStatsRangeAggregation, summarizeGuideMetrics } from '../lib/daily-metrics.ts'
import { growthEvents } from '../lib/growth-event.ts'
import { calendarAge, getBeijingDateStr } from '../lib/beijing-date.ts'
import { vaccinePlan } from '../lib/vaccine-plan.ts'

const birth = '2026-01-31'
const today = '2026-08-10'
const nodes = checkupSchedule(birth, null)

test('逐月指南覆盖、来源与安全等级，缺口或未审核内容不展示', () => {
  validateGuides(stages)
  assert.throws(() => validateGuides(stages.slice(1)))
  for (const patch of [{ sources: [] }, { reviewed: false }, { signs: '' }, { issues: '' }]) {
    const invalid = stages.map(stage => stage.month === 3 ? { ...stage, ...patch } : stage)
    assert.throws(() => validateGuides(invalid))
    assert.equal(guideForMonth(3, birth, today, null, invalid), null)
  }
  for (let month = 0; month <= 83; month++) {
    const guide = guideForMonth(month, birth, today, null)
    for (const key of ['food', 'signs', 'play', 'issues', 'stop', 'sleep', 'oral', 'supplements', 'support', 'next', 'consult', 'urgent', 'version']) {
      assert.ok(guide[key].length > 0)
    }
    assert.ok(guide.references.every(entry => entry.url.startsWith('https://')))
  }
  assert.equal(guideForMonth(84, birth, today, null), null)
  assert.equal(new Set(stages.slice(13, 37).map(stage => stage.title)).size, 24)
  for (const month of [13, 24, 25, 36, 37, 47, 48, 60, 72, 83]) {
    const guide = guideForMonth(month, birth, today, null)
    assert.doesNotMatch(guide.sleep, /婴儿入睡/)
    if (month >= 36) assert.ok(guide.sources.includes('preschool'))
  }
  assert.equal(guideForMonth(1, '2027-01-01', today, null), null)
  assert.match(guideForMonth(6, birth, today, null).food, /富铁/)
  assert.equal(new Set(stages.slice(0, 13).map(stage => stage.issues)).size, 13)
  assert.match(guideForMonth(6, birth, today, null).issues, /过敏.*血检/)
  assert.match(guideForMonth(0, birth, today, null).issues, /黄疸.*脐部/)
  assert.match(guideForMonth(24, birth, today, null).title, /两岁/)
  assert.match(guideForMonth(24, birth, today, null).support, /24 月龄儿保/)
  assert.match(guideForMonth(30, birth, today, null).title, /两岁半/)
  assert.match(guideForMonth(30, birth, today, null).issues, /两岁半/)
  assert.match(guideForMonth(36, birth, today, null).title, /三岁/)
  assert.match(guideForMonth(36, birth, today, null).support, /36 月龄随访/)
})

test('早产资料缺失或未到预产期不外推，矫正年龄仅用于发育互动', () => {
  const profile = { premature: true, dueDate: '2026-03-31' }
  const guide = guideForMonth(6, birth, today, profile)
  assert.equal(guide.corrected.months, 4)
  assert.equal(guide.play, stages[4].play)
  assert.doesNotMatch(guide.food, /富铁/)
  assert.match(guide.issues, /勿按足月儿/)
  assert.equal(guideForMonth(1, birth, today, profile).corrected, null)
  assert.match(guideForMonth(6, birth, today, { premature: true, dueDate: null }).play, /医生评估/)
  assert.equal(vaccinePlan(birth, today, []).items.find(item => item.itemKey === 'MenA:1').date, '2026-07-31')
})

test('访视按出院日，满月按日龄，听力、血检和年度随访分别建档', () => {
  assert.equal(nodes[0].start, null)
  assert.equal(checkupSchedule(birth, '2026-02-05')[0].end, '2026-02-12')
  assert.equal(nodes[1].start, '2026-02-28')
  assert.equal(nodes[1].end, '2026-03-02')
  assert.equal(visitsForMonth(nodes, birth, 1)[0].visitKey, 'full')
  assert.deepEqual(nodes.slice(2).map(node => node.month), [3, 6, 8, 12, 18, 24, 30, 36, 48, 60, 72])
  const keys = nodes.flatMap(node => node.items.map(entry => entry.itemKey))
  assert.deepEqual(keys.filter(key => key.startsWith('hearing:')), ['hearing:6', 'hearing:12', 'hearing:24', 'hearing:36'])
  assert.deepEqual(keys.filter(key => key.startsWith('blood:')), ['blood:6-8', 'blood:6-8', 'blood:18', 'blood:30', 'blood:48', 'blood:60', 'blood:72'])
})

test('单项检查跨月共享，撤销不抹掉到访记录', () => {
  const visits = [{ visitKey: 'month:6', date: today }]
  const result = { itemKey: 'blood:6-8', date: today, pending: true }
  const completed = checkupSchedule(birth, null, visits, [result])
  const blood = entries => entries.flatMap(node => node.items).filter(entry => entry.itemKey === result.itemKey)
  assert.deepEqual(blood(completed).map(entry => entry.result), [result, result])
  assert.equal(completed.find(node => node.month === 8).visit, null)
  const removed = checkupSchedule(birth, null, visits)
  assert.ok(blood(removed).every(entry => !entry.result))
  assert.equal(removed.find(node => node.month === 6).visit.date, today)
})

test('拒绝非法日期、错误项目、未来检查和窗口外血检', () => {
  assert.equal(parseCheckupWrite({ action: 'visit', date: '2026-02-30', key: 'full' }), null)
  assert.equal(parseCheckupWrite({ action: 'result', date: today, key: 'blood:6-8', pending: 'false' }), null)
  const check = (key, date) => validateCareDate({ action: 'result', key, date }, birth, '2026-12-01', nodes)
  assert.ok(check('invalid', today))
  assert.ok(check('blood:6-8', '2027-01-01'))
  assert.ok(check('blood:6-8', '2026-07-30'))
  assert.equal(check('blood:6-8', '2026-10-30'), null)
  assert.ok(check('blood:6-8', '2026-10-31'))
  assert.equal(check('blood:6-8', null), null)
  assert.ok(validateCareDate({ action: 'profile', profile: { dueDate: birth } }, birth, today, nodes))
})

test('摘要使用独立补剂日期和完整醒来日，缺记录时没有睡眠均值', () => {
  const options = { startDateStr: '2026-08-04', endDateStr: today, todayStr: today }
  const empty = summarizeGuideMetrics(buildStatsRangeAggregation([], [], options))
  assert.equal(empty.sleepMinutes, null)
  const stats = buildStatsRangeAggregation([
    { type: 'SOLID_FOOD', startTime: '2026-08-06T09:00:00+08:00', adGiven: true },
    { type: 'FORMULA', startTime: '2026-08-07T09:00:00+08:00', adGiven: true },
  ], [
    { id: 'both', type: 'AD_VITAMIN', recordedAt: '2026-08-06T12:00:00+08:00', adGiven: true, vitaminDGiven: true },
    { id: 'sleep', type: 'SLEEP', recordedAt: '2026-08-05T21:00:00+08:00', sleepStartTime: '2026-08-05T21:00:00+08:00', sleepEndTime: '2026-08-06T06:00:00+08:00' },
  ], options)
  const summary = summarizeGuideMetrics(stats)
  assert.deepEqual(summary, { adDays: 2, vitaminDDays: 1, sleepMinutes: 540, sleepDays: 1, solidMeals: 1 })
  assert.ok(!('ingredientCount' in summary))
})

test('北京跨月后两类通知独立且可重放，到访或关闭后旧通知失效', () => {
  const events = (time, membership, visits = []) => {
    const now = new Date(time)
    return growthEvents({ membership, babyId: 'baby', items: [], age: calendarAge(birth, getBeijingDateStr(now)),
      checkups: checkupSchedule(birth, null, visits) }, 'user', now)
  }
  const both = { monthAlert: true, checkupAlert: true }
  const morning = '2026-07-31T01:00:00Z'
  assert.equal(events('2026-07-30T15:59:59Z', both).size, 0)
  assert.equal(events(morning, both).size, 2)
  assert.deepEqual(events(morning, both), events('2026-07-31T01:30:00Z', both))
  assert.equal(events(morning, both, [{ visitKey: 'month:6', date: '2026-07-31' }]).size, 1)
  assert.equal(events(morning, { monthAlert: true }).size, 1)
  assert.equal(events(morning, null).size, 0)
  assert.equal(events('2026-07-31T02:01:00Z', both).size, 0)
})

test('第二期增量迁移保留旧成员，个人偏好按成员与版本隔离', () => {
  const db = new Database(':memory:')
  db.exec(`CREATE TABLE Baby(id TEXT PRIMARY KEY);
    CREATE TABLE BabyMember(id TEXT PRIMARY KEY);
    INSERT INTO BabyMember VALUES ('owner'), ('viewer');`)
  db.exec(readFileSync('prisma/migrations/20261222020000_age_guidance_checkups/migration.sql', 'utf8'))
  assert.equal(db.prepare('SELECT count(*) FROM BabyMember WHERE NOT monthAlert AND NOT checkupAlert').pluck().get(), 2)
  db.exec("INSERT INTO GrowthGuideState(memberId,guideKey,starred) VALUES('owner','v1:6',1),('viewer','v1:6',0),('owner','v2:6',0)")
  assert.equal(db.prepare('SELECT memberId FROM GrowthGuideState WHERE starred').pluck().get(), 'owner')
  db.exec("DELETE FROM BabyMember WHERE id='owner'")
  assert.equal(db.prepare('SELECT count(*) FROM GrowthGuideState').pluck().get(), 1)
  db.close()
})
