import test from 'node:test'
import assert from 'node:assert/strict'
import { careAgenda } from '../lib/care-agenda.ts'
import { checkupSchedule } from '../lib/checkups.ts'
import { guideForMonth } from '../lib/age-guidance.ts'
import { buildGrowthTimeline, resolveGrowthHash } from '../lib/growth-timeline.ts'
import { feedingObservation, feedingRecordText } from '../lib/growth-insights.ts'
import { summarizeDayMetrics, buildStatsRangeAggregation } from '../lib/daily-metrics.ts'
import { inGrowthPilot } from '../lib/growth-rollout.ts'

const today = '2026-12-26'
const birth = '2026-06-26'
const base = { babyId: 'a', today, birth, agenda: [], history: [], items: [], optional: [], optionalTargets: [] }
const memo = { date: '2026-12-27', id: 'memo', title: '带接种证', scheduledAt: '2026-12-26T16:30:00Z', completed: false }
const reference = { itemKey: 'sample:1', title: '参考项目', status: 'check', date: '2026-12-20', displayMonth: 6 }
const care = {
  babyId: 'a', nodes: checkupSchedule(birth, null),
  notes: [{ visitKey: 'month:3', followup: today, reviewedOn: null }],
}

test('首页和成长：复查优先于未来接种，已复查不再催促，来源宝宝不匹配不能合并', () => {
  const report = { ...base, agenda: [memo] }
  const result = careAgenda(report, care)
  assert.match(result.headline, /今天 · 复查/)
  assert.deepEqual(result.rows[0].target, { kind: 'checkup', month: 3, id: 'month:3' })
  assert.match(result.rows.at(-1).description, /00:30 · 家庭安排/)
  const reviewed = { ...care, notes: [{ ...care.notes[0], reviewedOn: today }] }
  assert.equal(careAgenda(report, reviewed).rows.some(entry => entry.kind === '复查'), false)
  assert.deepEqual(careAgenda(report, { ...care, babyId: 'b' }), careAgenda(report))
  const nodes = buildGrowthTimeline(base, care)
  assert.deepEqual(resolveGrowthHash(nodes, '#checkup-month%3A3')?.drawer, result.rows[0].target)
  assert.equal(resolveGrowthHash(nodes, '#checkup-wrong'), undefined)
})

test('医生日期不改变程序日；家庭安排与医生安排不同只列一次并提示核对', () => {
  const item = { ...reference, override: { date: '2026-12-29' } }
  const doctor = careAgenda({ ...base, items: [item] })
  assert.equal(doctor.items.length, 0)
  assert.match(doctor.headline, /12-29 · 医生安排/)
  const linked = careAgenda({ ...base, agenda: [memo], items: [{ ...item, memo }] })
  assert.equal(linked.rows.length, 1)
  assert.match(linked.headline, /12-27 00:30.*与医生安排不同.*12-29/)
  assert.equal(item.date, '2026-12-20')
  assert.equal(careAgenda({ ...base, items: [{ ...item, fact: { id: 'shot' } }] }).headline, '')
  assert.equal(careAgenda({ ...base, items: [{ ...reference, status: 'upcoming', date: '2028-01-01' }] }).headline, '')
})

test('照护资料未录入和明确非早产不是同一种受众；来源复核不冒充临床审核', () => {
  const general = guideForMonth(6, birth, today, null)
  assert.match(general.audience, /尚未确认/)
  assert.equal(general.guidanceType, 'general')
  assert.equal(general.policy.clinicalReviewer, null)
  assert.equal(guideForMonth(6, birth, today, { premature: false }).guidanceType, 'term')
  assert.equal(guideForMonth(6, birth, today, { premature: true }).guidanceType, 'premature')
})

test('日数据、七日摘要和家长提示共用瓶喂口径，不用亲喂时长或空值代替奶量', () => {
  const feeds = [{ type: 'BREAST_MILK', startTime: `${today}T11:00:00+08:00`, leftBreastDuration: 10 }]
  const summary = () => buildStatsRangeAggregation(feeds, [], { startDateStr: '2026-12-20', endDateStr: today, todayStr: today }).summary
  assert.equal(summarizeDayMetrics(feeds, [], today).milkMl, null)
  assert.doesNotMatch(feedingRecordText(summary()), /0 ml/)
  assert.match(feedingObservation(summary()), /总摄入/)
  feeds.push({ type: 'FORMULA', startTime: `${today}T12:00:00+08:00`, formulaAmount: 100 },
    { type: 'BREAST_MILK_BOTTLE', startTime: `${today}T13:00:00+08:00` })
  const day = summarizeDayMetrics(feeds, [], today)
  const week = summary()
  for (const key of ['milkMl', 'measuredBottleCount', 'bottleCount']) assert.equal(day[key], week[key])
  assert.deepEqual([day.milkMl, day.measuredBottleCount, day.bottleCount], [100, 1, 2])
  assert.match(feedingObservation(week), /部分瓶喂/)
  feeds.splice(0, 3, { type: 'SOLID_FOOD', startTime: `${today}T22:00:00+08:00` })
  assert.match(feedingObservation(summary()), /只记录了辅食/)
})

test('灰度名单精确匹配宝宝，不按前缀开放；默认不影响旧部署', () => {
  assert.equal(inGrowthPilot('baby-2', ''), true)
  assert.equal(inGrowthPilot('baby-2', 'baby-1, baby-2 '), true)
  assert.equal(inGrowthPilot('baby-2', 'baby-20, baby-1'), false)
  assert.equal(inGrowthPilot('baby-1', ' , '), false)
})
