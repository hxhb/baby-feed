import test from 'node:test'
import assert from 'node:assert/strict'
import { checkupSchedule, visitMonths } from '../lib/checkups.ts'
import { checkupPreparation, checkupPreparationSources, sharedBloodPreparation } from '../lib/checkup-preparation.ts'
import { buildGrowthTimeline } from '../lib/growth-timeline.ts'

const birth = '2026-01-31'
const today = '2026-08-10'
const schedule = (visits = [], results = []) => checkupSchedule(birth, '2026-02-03', visits, results)

test('儿保准备说明覆盖全部既有随访节点，复用 focus，问句有针对性且不改排期', () => {
  const nodes = schedule()
  assert.deepEqual(nodes.map(node => node.visitKey), ['home', 'full', ...visitMonths.map(month => `month:${month}`)])
  const before = structuredClone(nodes)
  const preparation = nodes.map(checkupPreparation)
  for (const [index, content] of preparation.entries()) {
    assert.ok(content, nodes[index].visitKey)
    assert.equal(content.attention[0], nodes[index].focus)
    assert.ok(content.attention.length >= 2)
    assert.ok(content.questions.length >= 2 && content.questions.length <= 3)
    assert.ok(content.questions.every(question => question.endsWith('？')))
    assert.ok(content.sources.includes(checkupPreparationSources.care))
    if (nodes[index].month <= 36) assert.ok(content.sources.includes(checkupPreparationSources.development))
  }
  assert.equal(new Set(preparation.map(content => content.questions.join(''))).size, nodes.length)
  for (const key of ['month:1', 'month:2', 'month:7', 'month:13', 'month:47', 'unknown']) {
    assert.equal(checkupPreparation({ visitKey: key, focus: '', items: [], visit: null }), null)
  }
  const six = checkupPreparation(nodes.find(node => node.visitKey === 'month:6'))
  assert.match(six.attention.join(''), /生长曲线.*铁.*翻身、抓握/)
  assert.match(six.attention.join(''), /听力筛查/)
  assert.match(six.questions.join(''), /辅食准备、铁摄入/)
  assert.deepEqual(nodes, before)
})

test('6–8 月龄血检提醒不产生 7 月龄随访，状态共享且已做不催重复', () => {
  const stage = (results = []) => schedule([], results)
  const six = results => stage(results).find(node => node.visitKey === 'month:6')
  const eight = results => stage(results).find(node => node.visitKey === 'month:8')
  assert.equal(sharedBloodPreparation(six([])).status, 'unrecorded')
  assert.match(sharedBloodPreparation(six([])).attention, /共一次.*未记录不代表没做/)
  assert.equal(sharedBloodPreparation(stage().find(node => node.visitKey === 'month:12')), null)
  const recorded = { itemKey: 'blood:6-8', date: today, pending: false, resultValue: '118', unit: 'g/L' }
  const variants = [
    [recorded, 'recorded', /已有记录.*不因月龄变化重复安排/],
    [{ ...recorded, pending: true }, 'pending', /结果待出.*不因查看不同月龄而重复检查/],
    [{ ...recorded, date: birth }, 'review', /日期需核对.*不自行补检/],
  ]
  for (const [result, status, text] of variants) {
    const prepared = sharedBloodPreparation(six([result]))
    assert.equal(prepared.status, status)
    assert.deepEqual(prepared, sharedBloodPreparation(eight([result])))
    assert.match(prepared.attention, text)
    assert.ok(checkupPreparation(eight([result])).questions.includes(prepared.question))
  }
  const report = { birth, today, items: [], optional: [], optionalTargets: [], agenda: [], history: [] }
  const active = buildGrowthTimeline(report, { nodes: stage() })
  assert.equal(active[7].checkups.length, 0)
  assert.equal(active[7].bloodReminder.visitKey, 'month:6')
  assert.equal(buildGrowthTimeline(report, { nodes: stage([recorded]) })[7].bloodReminder, undefined)
})

test('已登记的到访作为回顾，已有检查保留而不填充或覆盖用户记录', () => {
  const result = { itemKey: 'hearing:12', date: '2027-02-01', pending: false, resultValue: '已完成' }
  const nodes = schedule([{ visitKey: 'month:12', date: '2027-02-01' }], [result])
  const node = nodes.find(entry => entry.visitKey === 'month:12')
  const before = structuredClone(node)
  const content = checkupPreparation(node)
  assert.equal(content.completed, true)
  assert.match(content.attention.join(''), /不因这份提示自行重复检查/)
  assert.deepEqual(node, before)
})
