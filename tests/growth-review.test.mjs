import test from 'node:test'
import assert from 'node:assert/strict'
import { candidateProduct, componentsFor } from '../lib/vaccine-rules.ts'
import { vaccinePlan } from '../lib/vaccine-plan.ts'
import { buildVaccineProgressGroups } from '../lib/vaccine-progress.ts'
import { growthAlerts } from '../lib/growth-alerts.ts'
import { loadPlan } from '../lib/growth-service.ts'

const quad = (date, dose) => ({ id: String(dose), vaccineProduct: 'Quad', vaccineName: '四联', vaccineDoseNumber: dose, recordedAt: date })
const course = [quad('2026-04-15', 1), quad('2026-05-15', 2), quad('2026-06-15', 3)]
const target = (rows, dose, today = '2026-06-22') => vaccinePlan('2026-01-01', today, rows).items.find(item => item.itemKey === `DTaP:${dose}`)

test('四联按北京自然月计算间隔，不重复计脊灰', () => {
  assert.deepEqual(componentsFor('Quad'), ['DTaP', 'Hib'])
  assert.equal(target([course[0], quad('2026-05-13', 2)], 2).status, 'review')
  assert.equal(target(course.slice(0, 2), 3).earliest, '2026-06-15')
  assert.equal(target(course.slice(0, 2), 3).end, '2026-06-30')
  assert.equal(target(course, 4).earliest, '2027-07-01')
  assert.equal(target(course, 4).end, '2028-01-31')
  assert.equal(target(course, 4, '2028-02-01').status, 'review')
  assert.equal(target([...course, quad('2028-01-31', 4)], 4, '2028-02-01').status, 'covered')
  assert.equal(target([...course, quad('2028-02-01', 4)], 4, '2028-02-02').status, 'review')
  assert.equal(vaccinePlan('2026-01-01', '2026-06-22', course).items.some(item => item.itemKey.startsWith('Polio:') && item.fact), false)
})

test('旧名称只作候选，载体不明不能认定具体产品', () => {
  assert.equal(candidateProduct('无细胞百白破 B 型流感嗜血杆菌联合疫苗'), 'Quad')
  assert.equal(candidateProduct('乙肝（酿酒酵母）'), 'HepB')
  assert.equal(candidateProduct('5价轮状病毒疫苗'), 'RV5')
  assert.equal(candidateProduct('乙脑（减毒）'), 'JEL')
  assert.equal(candidateProduct('13价肺炎疫苗'), undefined)
  assert.equal(candidateProduct('未知联合疫苗'), undefined)
  assert.equal(target([{ ...course[0], vaccineProduct: null }], 1).status, 'review')
})

test('产品进度按北京时间跨日，旧手足口记录不阻塞无关项目', () => {
  const row = { id: 'old', vaccineName: '手足口病疫苗', recordedAt: '2026-07-01T16:00:00Z' }
  assert.equal(buildVaccineProgressGroups([row])[0].latestDate, '2026-07-02')
  assert.equal(target([row], 1, '2026-07-03').status, 'check')
})

test('自选预约仅在实际记录可核实时满足，混淆剂次保留待核实', async () => {
  const now = new Date('2026-12-22T01:00:00Z')
  const memo = { babyId: 'baby', id: 'memo', scheduledAt: new Date('2026-12-22T01:30:00Z'), completed: false }
  const history = []
  const db = { baby: { findUniqueOrThrow: async () => ({
    birthDate: '2026-01-01', healthRecords: history, growthLinks: [{ itemKey: 'optional:EV71:1', memo }],
  }) } }
  const alerts = async () => growthAlerts({ ...await loadPlan(db, 'baby', now), membership: { growthBooking: true } }, now)
  assert.equal((await alerts()).size, 1)
  history.push({ id: 'shot', vaccineName: 'EV71疫苗', vaccineDoseNumber: 2, vaccineProduct: 'EV71', recordedAt: '2026-12-21' })
  assert.equal((await alerts()).size, 1)
  history[0].vaccineDoseNumber = 1
  assert.equal((await alerts()).size, 0)
})
