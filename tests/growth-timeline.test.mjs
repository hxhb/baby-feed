import test from 'node:test'
import assert from 'node:assert/strict'
import { monthSummaries, stages, guideVersion, summarizeStage, guideForMonth } from '../lib/age-guidance.ts'
import { monthAnchor } from '../lib/beijing-date.ts'
import { checkupSchedule } from '../lib/checkups.ts'
import { loadPlan } from '../lib/growth-service.ts'
import { observations } from '../lib/milestones.ts'
import { vaccineAgenda } from '../lib/vaccine-agenda.ts'
import { normalizeStatsTab, statsHref, selectStatsBaby } from '../lib/stats-navigation.ts'
import { visibleGrowthMonth, growthMonthInView } from '../lib/growth-scroll.ts'
import { summarizeMonthEvents, vaccineStatus, visitStatus } from '../lib/growth-event-summary.ts'
import {
  buildGrowthTimeline, correctedAge, growthAttention, growthHref, normalizeGrowthQuery,
  resolveGrowthHash, visibleTimelineMonths, legacyGrowthMonth, monthRailLabel, guidanceSummaryForMonth, growthAlertPatch, shortGrowthCue,
} from '../lib/growth-timeline.ts'

const birth = '2026-01-31'
const today = '2028-01-31'
const empty = { birth, today, age: { months: 24 }, items: [], optional: [], optionalTargets: [], history: [], agenda: [] }
const months = (nodes, current, selected) => visibleTimelineMonths(nodes, current, selected).map(node => node.month)
const guideState = month => ({ guideKey: `${guideVersion}:${month}`, starred: true, read: false, deferred: false })
const shot = (id, date, product) => ({ id, recordedAt: date, vaccineName: product, vaccineProduct: product, vaccineDoseNumber: 1 })
async function report({ choices = [], records = [], memos = [], links = [] } = {}) {
  const plan = await loadPlan({ baby: { findUniqueOrThrow: async () => ({
    birthDate: birth, healthRecords: records, vaccineChoices: choices, vaccineOverrides: [], growthLinks: links,
  }) } }, 'baby', new Date(`${today}T12:00:00+08:00`))
  return { ...plan, agenda: vaccineAgenda(memos, plan.links) }
}

test('月龄摘要复用原始指南，稀疏时间轴涵盖 0–12 月、当前窗口、收藏和任意聚焦月', () => {
  assert.deepEqual(monthSummaries, stages.map(summarizeStage))
  assert.ok(monthSummaries.every(entry => entry.digest.changes && entry.digest.play && entry.digest.feeding && entry.digest.issues))
  const nodes = buildGrowthTimeline(empty, null, null, [guideState(55), { ...guideState(56), starred: false }])
  assert.equal(nodes.length, 84)
  assert.deepEqual(months(nodes, 24, 83), [...Array.from({ length: 13 }, (_, month) => month), 23, 24, 25, 26, 55, 83])
  assert.deepEqual(months(nodes, 0), [...Array.from({ length: 13 }, (_, month) => month), 55])
  assert.deepEqual(months(nodes, 83).slice(-2), [82, 83])
  assert.ok(months(nodes, 24, 80).includes(80))
})

test('国家计划按 displayMonth，实际记录及待办独立按北京时间月龄，旧深链接打开匹配详情', async () => {
  const memo = { id: 'memo1', babyId: 'baby', title: '五联接种', scheduledAt: new Date('2027-03-30T16:00:00Z'), completed: false }
  const source = await report({
    records: [shot('actual', '2027-12-30T16:00:00Z', 'VarV')],
    memos: [memo], links: [{ itemKey: 'DTaP:1', memo }],
  })
  const nodes = buildGrowthTimeline(source)
  assert.equal(nodes[14].memos[0].id, 'memo1')
  assert.equal(nodes[23].records[0].id, 'actual')
  assert.ok(nodes[2].vaccines.some(entry => entry.target.itemKey === 'DTaP:1'))
  assert.ok(months(nodes, 24).includes(14))
  assert.ok(months(nodes, 24).includes(23))
  assert.equal(legacyGrowthMonth(nodes, 24, 'vaccines'), 14)
  assert.deepEqual(resolveGrowthHash(nodes, '#memo-memo1'), { month: 14, drawer: { kind: 'memo', id: 'memo1' } })
  assert.deepEqual(resolveGrowthHash(nodes, '#DTaP%3A1'), { month: 2, drawer: { kind: 'vaccine', id: 'DTaP:1' } })
  assert.equal(resolveGrowthHash(nodes, '#%'), undefined)
})

test('自选偏好加入时间轴但不伪造实际接种，非活跃偏好不产生推荐节点', async () => {
  const source = await report({ choices: [
    { product: 'VarV', preference: '有意接种' },
    { product: 'Hib', preference: '已开始' },
    { product: 'IIV', preference: '已完成' },
    { product: 'EV71', preference: '暂不考虑' },
    { product: 'RV5', preference: '需咨询' },
  ] })
  const nodes = buildGrowthTimeline(source)
  const entries = nodes.flatMap(node => node.vaccines.filter(entry => entry.optional))
  assert.deepEqual(entries.map(entry => entry.optional.code).sort(), ['Hib', 'IIV', 'VarV'])
  assert.ok(entries.every(entry => entry.target.fact === null))
  assert.ok(nodes[12].vaccines.some(entry => entry.optional?.code === 'VarV'))
  assert.ok(nodes[2].vaccines.some(entry => entry.optional?.code === 'Hib'))
  assert.ok(nodes[6].vaccines.some(entry => entry.optional?.code === 'IIV'))
})

test('儿保按节点月份，7 月血检只在共享结果未完成或待核实时出现', () => {
  const base = checkupSchedule(birth, null)
  const active = buildGrowthTimeline(empty, { nodes: base })
  assert.ok(base.every(node => months(active, 24).includes(node.month)))
  assert.equal(legacyGrowthMonth(active, 25, 'checkups'), 30)
  assert.equal(active[7].bloodReminder.visitKey, 'month:6')
  const result = { itemKey: 'blood:6-8', date: monthAnchor(birth, 7), pending: false }
  const completed = buildGrowthTimeline(empty, { nodes: checkupSchedule(birth, null, [], [result]) })
  assert.equal(completed[7].bloodReminder, undefined)
  assert.ok(buildGrowthTimeline(empty, { nodes: checkupSchedule(birth, null, [], [{ ...result, pending: true }]) })[7].bloodReminder)
  assert.ok(buildGrowthTimeline(empty, { nodes: checkupSchedule(birth, null, [], [{ ...result, date: birth }]) })[7].bloodReminder)
})

test('发育记录按真实观察月龄分组，加上已收藏月，忽略非法观察日期', () => {
  const records = observations(birth, today, [
    { id: '1', skill: 'word', date: monthAnchor(birth, 19), description: '' },
    { id: '2', skill: 'word', date: monthAnchor(birth, 20), description: '' },
    { id: '3', skill: 'word', date: monthAnchor(birth, 30), description: '' },
  ])
  const nodes = buildGrowthTimeline(empty, null, { records }, [guideState(48)])
  assert.equal(nodes[19].milestones[0].first, true)
  assert.equal(nodes[20].milestones[0].first, false)
  assert.equal(nodes[30].milestones.length, 0)
  assert.ok(months(nodes, 24).includes(19))
  assert.ok(months(nodes, 24).includes(20))
  assert.ok(months(nodes, 24).includes(48))
})

test('兼容旧查询、规范参数和月龄边界，预产期矫正仅限未满 24 月', () => {
  assert.deepEqual(normalizeGrowthQuery({ section: 'vaccines', view: 'history', month: '8' }), { topic: 'vaccines', month: 8 })
  assert.deepEqual(normalizeGrowthQuery({ section: 'care', month: '83' }), { topic: 'checkups', month: 83 })
  assert.deepEqual(normalizeGrowthQuery({ section: 'vaccines', filter: 'all', month: '0' }), { topic: undefined, month: 0 })
  assert.deepEqual(normalizeGrowthQuery({ filter: 'vaccines' }), { topic: 'vaccines', month: undefined })
  for (const month of ['', '-1', '84', '1.5', 'not-a-month']) assert.equal(normalizeGrowthQuery({ month }).month, undefined)
  const url = new URL(growthHref('baby', 83), 'https://example.test')
  assert.equal(url.pathname, '/stats')
  assert.deepEqual(Object.fromEntries(url.searchParams), { tab: 'growth', babyId: 'baby', month: '83' })
  assert.deepEqual([0, 1, 6, 12, 13, 18, 24, 72, 83].map(monthRailLabel), ['新生儿', '1月', '6月', '1岁', '13月', '1岁半', '2岁', '6岁', '83月'])
  const profile = { premature: true, dueDate: '2026-03-01' }
  assert.equal(correctedAge(empty, profile), null)
  assert.equal(correctedAge({ ...empty, age: { months: 2 }, today: '2026-03-31' }, profile).months, 0)
})

test('统计成长子页受功能开关控制，跨子页保留宝宝上下文，普通统计 URL 不含月龄', () => {
  assert.equal(normalizeStatsTab('growth', true), 'growth')
  assert.equal(normalizeStatsTab('growth', false), 'dashboard')
  assert.equal(normalizeStatsTab('insights', false), 'insights')
  assert.equal(normalizeStatsTab('memos', true), 'memos')
  assert.equal(normalizeStatsTab('unknown', true), 'dashboard')
  assert.equal(statsHref('dashboard'), '/stats')
  assert.equal(statsHref('memos', 'baby', 6), '/stats?tab=memos&babyId=baby')
  assert.equal(statsHref('growth', 'baby', 6), '/stats?tab=growth&babyId=baby&month=6')
})

test('早产宝宝卡片复用矫正指南，暂缓和阅读状态保留，不另造足月喂养建议', () => {
  const profile = { premature: true, dueDate: '2026-03-01' }
  const source = { ...empty, age: { months: 6 }, today: '2026-08-10' }
  const nodes = buildGrowthTimeline(source, { profile, nodes: [] }, null, [
    { ...guideState(6), read: true, deferred: true },
  ])
  assert.equal(nodes[6].title, '按随访安排支持宝宝成长')
  assert.match(nodes[6].food, /随访团队/)
  assert.match(nodes[6].issues, /勿按足月儿/)
  assert.equal(nodes[6].starred, true)
  assert.equal(nodes[6].read, true)
  assert.equal(nodes[6].deferred, true)
  assert.equal(nodes[24].title, stages[24].title)
})

test('提醒卡只在预约、待核实项目或实际记录有问题时出现', () => {
  assert.deepEqual(growthAttention(empty), { next: undefined, agenda: [], items: [], records: [], hasAttention: false })
  const attention = growthAttention({ ...empty, items: [
    { status: 'upcoming', date: '2028-02-01' }, { status: 'check', date: today },
    { status: 'review', date: today }, { status: 'review', date: '2030-02-01' },
    { status: 'check', date: today, memo: { completed: false } }, { status: 'covered', fact: {}, date: today },
  ], history: [{ issue: '' }, { issue: '待核实' }], agenda: [{ completed: true }, { date: '2028-02-01', id: 'next' }] })
  assert.equal(attention.next.id, 'next')
  assert.equal(attention.agenda.length, 1)
  assert.equal(attention.items.length, 2)
  assert.equal(attention.records.length, 1)
  assert.equal(attention.hasAttention, true)
  assert.equal(growthAttention({ ...empty, items: [{ status: 'review', date: '2030-02-01' }] }).hasAttention, false)
})

test('心智模型：垂直主动阅读、间隙和顶栏位置选择真实可见月龄', () => {
  const cards = [{ month: 0, top: -100, bottom: 30 }, { month: 1, top: 42, bottom: 160 },
    { month: 6, top: 176, bottom: 650 }, { month: 18, top: 666, bottom: 780 }]
  assert.equal(visibleGrowthMonth(cards, 60, 700), 1)
  assert.equal(visibleGrowthMonth(cards, 170, 700), 6)
  assert.equal(visibleGrowthMonth(cards, 600, 700), 6)
  assert.equal(visibleGrowthMonth(cards, 660, 780), 18)
  assert.equal(visibleGrowthMonth(cards, 800, 900), undefined)
  assert.equal(growthMonthInView(cards, 6, 60, 150), false)
  assert.equal(growthMonthInView(cards, 6, 60, 700), true)
  assert.equal(shortGrowthCue('抱稳头颈，换尿布时让宝宝看见你的脸，轻声描述正在做的事。'), '抱稳头颈，换尿布时让宝宝看见你的脸')
})

test('未确认照护资料或读取失败不显示足月建议，优先同宝宝权威指南', () => {
  const source = { ...empty, babyId: 'baby', today: '2026-08-10', age: { months: 6 } }
  const premature = { premature: true, dueDate: '2026-03-01' }
  const term = { premature: false, dueDate: null }
  assert.equal(guidanceSummaryForMonth(6, birth, source.today).guidanceAvailable, false)
  assert.equal(buildGrowthTimeline(source)[6].food, '')
  assert.equal(buildGrowthTimeline(source, { profile: term, nodes: [] }, null, [], [], false)[6].guidanceAvailable, false)
  const authority = { babyId: 'baby', month: 6, guide: guideForMonth(6, birth, source.today, premature) }
  const withGuide = buildGrowthTimeline(source, null, null, [], [authority])
  assert.equal(withGuide[6].title, '按随访安排支持宝宝成长')
  assert.equal(withGuide[5].guidanceAvailable, false)
  const staleTerm = { ...authority, guide: guideForMonth(6, birth, source.today, term) }
  assert.match(buildGrowthTimeline(source, { profile: premature, nodes: [] }, null, [], [staleTerm])[6].food, /随访团队/)
  assert.equal(buildGrowthTimeline(source, { profile: premature, nodes: [] }, null, [], [staleTerm], false)[6].guidanceAvailable, false)
  assert.equal(buildGrowthTimeline(source, null, null, [], [{ ...authority, babyId: 'another' }])[6].guidanceAvailable, false)
})

test('显式宝宝参数无效、空值、重复或失去权限不回退，只有未指定才使用默认', () => {
  const babies = [{ id: 'first' }, { id: 'second' }]
  for (const request of ['', 'missing', ['first', 'second'], ['first'], null]) {
    assert.deepEqual(selectStatsBaby(babies, 'second', request), { selected: null, invalid: true })
  }
  assert.deepEqual(selectStatsBaby(babies, 'second', 'first'), { selected: 'first', invalid: false })
  assert.deepEqual(selectStatsBaby(babies, 'second', undefined), { selected: 'second', invalid: false })
  assert.deepEqual(selectStatsBaby(babies, 'revoked', undefined), { selected: 'first', invalid: false })
})

test('提醒成功后合并实际写入的开关，连续全量保存不覆盖前一次成功开关', () => {
  const initial = { growthDue: false, growthBooking: false, checkupAlert: false, monthAlert: false, followupAlert: false }
  const first = { ...initial, ...growthAlertPatch({ action: 'alerts', due: true, booking: false, checkupAlert: true }) }
  const second = { ...first, ...growthAlertPatch({ action: 'alerts', due: first.growthDue, booking: true, checkupAlert: first.checkupAlert }) }
  assert.deepEqual(second, { ...initial, growthDue: true, growthBooking: true, checkupAlert: true })
  assert.deepEqual(growthAlertPatch({ action: 'choice', due: true }), {})
})

test('月龄简报只按真实接种记录 ID 和到访计数，去重联合成分及家庭安排，未来参考不当作完成或待处理', () => {
  const node = buildGrowthTimeline(empty)[24]
  const fact = { id: 'combo', date: today }
  const memo = { id: 'appointment', date: '2028-02-04', scheduledAt: '2028-02-04T02:00:00Z', completed: false }
  const filled = {
    ...node, vaccines: [
      { target: { fact, status: 'covered' } },
      { target: { fact, status: 'covered' } },
      { target: { status: 'check', date: today, memo } },
      { target: { status: 'review', date: '2030-02-01' } },
    ],
    records: [{ id: fact.id, issue: '' }], memos: [memo],
    checkups: [{ visitKey: 'month:24', visit: {} }], milestones: [{ id: 'milestone' }],
  }
  const summary = summarizeMonthEvents(filled, today, 24)
  assert.deepEqual(summary.recorded, ['接种记录 1条', '已到访 1次', '发育观察 1条'])
  assert.deepEqual(summary.reference, ['家庭安排 1项', '接种参考 1项'])
  assert.equal(summary.hasAttention, false)
  assert.equal(summary.hasRecorded, true)
  const future = summarizeMonthEvents({ ...node, vaccines: [{ target: { status: 'upcoming', date: '2029-01-01' } }],
    checkups: [{ visitKey: 'month:36', start: '2029-01-01', end: '2029-01-31', visit: null }] }, today, 24)
  assert.equal(future.hasAttention, false)
  assert.equal(future.hasRecorded, false)
  assert.match(vaccineStatus({ target: { memo: { ...memo, scheduledAt: '2028-01-01T01:00:00Z' } } }, today).label, /日期|已过/)
  assert.equal(visitStatus({ start: today, end: today }, today).tone, 'attention')
})
