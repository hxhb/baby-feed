import { calendarAge, getBeijingDateStr, monthAnchor, shiftBeijingDate } from './beijing-date.ts'
import { guideCode } from './vaccine-guide.ts'
import { candidateProduct, componentsFor, isProduct, programFamily, rules, source, validateRules, version, type Product, type Program } from './vaccine-rules.ts'

export interface Shot {
  id: string
  updatedAt?: Date | string
  recordedAt: Date | string
  vaccineName: string | null
  vaccineProduct?: string | null
  vaccineKind?: string | null
  vaccineDoseNumber?: number | null
  vaccineManufacturer?: string | null
  vaccineTotalDoses?: number | null
}

type Adjustment = { itemKey: string; date: string; reason: string }
type Evidence = { id: string; date: string; product: Product }
const live = ['JEL', 'MMR', 'HepAL', 'VarV']
const later = (...dates: string[]) => dates.sort().at(-1)!

function nameConflicts(product: Product, name: string) {
  const topic = guideCode(name)
  if (topic === 'Polio') {
    if (/口服|减毒/.test(name)) return product !== 'bOPV'
    if (/注射|灭活/.test(name)) return product !== 'IPV'
    return product !== 'IPV' && product !== 'bOPV'
  }
  if (topic === 'MenA' && product === 'MenAC' && !/A\s*群/i.test(name) && !candidateProduct(name)) return false
  if (topic === 'JE') return product !== 'JEL' && product !== 'JEI'
  if (topic === 'HepA') return product !== 'HepAL' && product !== 'HepAI'
  if (topic) return topic !== product
  if (/乙型肝炎/.test(name)) return product !== 'HepB'
  if (/甲型肝炎/.test(name)) return product !== 'HepAL' && product !== 'HepAI'
  if (/肺炎|PCV/i.test(name)) return product !== 'PCV13CRM'
  if (/轮状/.test(name)) return product !== 'RV5'
  if (/流感/.test(name)) return product !== 'IIV'
  return false
}

function lowerBound(key: Program, birth: string, evidence: Evidence[], interval?: string, product?: Product | null) {
  const last = evidence.at(-1)
  if (!last || !interval) return birth
  if (product === 'Quad' && last.product === 'Quad' && evidence.length < 3) return monthAnchor(last.date, 1)
  const amount = parseInt(interval)
  const minimum = interval.endsWith('m') ? monthAnchor(last.date, amount) : shiftBeijingDate(last.date, amount)
  return key === 'HepB' && evidence.length === 2 ? later(minimum, monthAnchor(evidence[0].date, 4)) : minimum
}

export function vaccinePlan(birth: string, today: string, shots: Shot[], overrides: Adjustment[] = [], pack = rules, asOf?: Date) {
  const age = calendarAge(birth, today)
  const history = shots.map(shot => {
    const saved = isProduct(shot.vaccineProduct) ? shot.vaccineProduct : null
    const name = shot.vaccineName ?? ''
    const productConflict = !!saved && nameConflicts(saved, name)
    const product = productConflict ? null : saved
    const date = getBeijingDateStr(shot.recordedAt)
    const candidate = product ?? candidateProduct(name) ?? null
    const components = [...new Set([
      ...(saved ? componentsFor(saved) : []),
      ...(candidate ? componentsFor(candidate) : []),
    ])]
    const invalidDate = !age || date < birth || date > today || !!asOf && new Date(shot.recordedAt) > asOf
    const issue = productConflict ? '产品码与疫苗名称不一致，请对照接种证核实'
      : invalidDate ? '请核实接种日期'
      : !shot.vaccineDoseNumber ? '请对照接种证补录针次和总针数'
      : !product ? '请对照接种证确认产品与剂次'
      : shot.vaccineKind === 'emergency' ? '应急剂次单独保留，常规覆盖请核实' : ''
    return { ...shot, product, productConflict, candidate, date, components, invalidDate, issue, counted: [] as string[] }
  }).sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id))
  const accepted = new Map<Program, Evidence[]>()
  if (pack !== rules) validateRules(pack)
  const active = pack.filter(rule => rule.start <= today && today <= rule.end && rule.bornFrom <= birth && birth <= rule.bornUntil)
  const unknown = history.filter(row => !row.candidate && !row.invalidDate)
  const items = !age ? [] : active.flatMap(rule => {
    const { key, title, intervals } = rule
    const rows = history.filter(row => row.components.includes(key))
    const alternative = ({ JEL: 'JEI', JEI: 'JEL', HepAL: 'HepAI', HepAI: 'HepAL' } as Partial<Record<Program, Program>>)[key]
    const other = alternative && history.some(row => row.product === alternative && !row.invalidDate && row.vaccineDoseNumber)
    if (other && !rows.length) return []
    const choice = !!alternative && !other && !rows.some(row => row.product && !row.invalidDate && row.vaccineDoseNumber)
    if (choice && (key === 'JEI' || key === 'HepAI')) return []
    const evidence: Evidence[] = []
    accepted.set(key, evidence)
    let conflict = other ? '不同剂型衔接请向门诊核实' : ''
    const menA = accepted.get('MenA') ?? []
    const menGap = key === 'MenAC' && menA.length ? monthAnchor(menA.at(-1)!.date, menA.length === 1 ? 3 : 12) : birth
    for (const row of rows) {
      const { date, product, id } = row
      if (row.productConflict || !row.vaccineDoseNumber) {
        conflict = row.issue
        continue
      }
      if (row.vaccineKind === 'emergency' && key === 'MMR' && date >= monthAnchor(birth, 6) && date < monthAnchor(birth, 8)) {
        row.issue = '6～7 月龄应急麻腮风不计入常规剂次'
        continue
      }
      const index = evidence.length
      const previous = evidence.at(-1)
      const minimum = lowerBound(key, birth, evidence, intervals[index - 1], product)
      const sameDay = rows.some(otherRow => otherRow !== row && otherRow.date === date)
      const minAge = key === 'MenAC' ? 24 : key === 'DTaP' && product === 'Quad' ? 3 : rule.months[0]
      const gap = history.some(record => !record.invalidDate && live.includes(record.product ?? '') && record.date < date && shiftBeijingDate(record.date, 28) > date)
      let reason = conflict || (!row.product || row.vaccineKind === 'emergency' || row.invalidDate ? row.issue : '')
      const combined = product === 'Penta' || product === 'Quad'
      if (combined && (index > 3 || (index === 3 && date < monthAnchor(birth, 18)))) reason = '请核实联合疫苗加强剂次'
      if (combined && index < 3 && date >= monthAnchor(birth, 6)) reason = '请核实联合疫苗延迟接种程序'
      if (combined && index === 3 && date >= monthAnchor(birth, product === 'Quad' ? 25 : 19)) reason = '请核实联合疫苗加强时间'
      if (product === 'DTaP' && date < '2025-01-01' && date < monthAnchor(birth, 3)) reason = '历史程序起始年龄需核实'
      if (product === 'IPV' && index === 3 && date < monthAnchor(birth, 18)) reason = '请核实 IPV 加强程序'
      if (row.vaccineDoseNumber && previous?.product === product && row.vaccineDoseNumber === rows.find(entry => entry.id === previous.id)?.vaccineDoseNumber) reason = '疑似重复剂次，请核实'
      if (!reason && sameDay) reason = '同日成分重复，请核实'
      if (!reason && (index >= rule.months.length || (row.vaccineDoseNumber && row.vaccineDoseNumber > index + 1))) reason = '剂次缺失或超出程序'
      if (!reason && (date < monthAnchor(birth, minAge) || date < minimum || date < menGap || (live.includes(key) && gap))) reason = '年龄或接种间隔需核实'
      if (!reason && key === 'Polio' && product === 'bOPV' && (index < 2 || (index === 3 && date < monthAnchor(birth, 48)))) reason = '需核实 IPV 及口服程序'
      if (!reason && key === 'JEI' && index === 1 && previous && date > shiftBeijingDate(previous.date, 10)) reason = '乙脑灭活前两剂间隔需核实'
      if (!reason && key === 'MenA' && date >= monthAnchor(birth, 24)) reason = '请核实流脑疫苗种类'
      if (!reason && key === 'BCG' && date >= monthAnchor(birth, 48)) reason = '请核实卡介苗记录'
      if (!reason && key === 'DTaP' && index === 4 && date < monthAnchor(birth, 72)) reason = '请核实加强剂次'
      if (reason || !product) {
        conflict = reason || '请确认疫苗'
        row.issue = conflict
        continue
      }
      row.counted.push(title)
      evidence.push({ id, product, date })
    }
    const combo = evidence[0]?.product
    const consistent = evidence.every(entry => entry.product === combo)
    const start = combo === 'Quad' || (combo === 'Penta' && evidence[0].date >= monthAnchor(birth, 3)) ? 3 : 2
    const schedule = consistent && (combo === 'Penta' || combo === 'Quad')
      ? [start, start + 1, start + 2, 18, 72].slice(0, rule.months.length)
      : rule.months
    const plannedEvidence: Evidence[] = []
    return (choice ? [schedule[0]] : schedule).map((month, index) => {
      const family = programFamily(key)
      const itemKey = `${other ? key : family}:${index + 1}`
      const fact = evidence[index] ?? null
      const prior = evidence[index - 1]
      const override = overrides.find(entry => entry.itemKey === itemKey) ?? null
      const projected = !fact && index > evidence.length
      const secondJE = key === 'JEI' && index === 1
      const due = monthAnchor(birth, month)
      const earliest = later(due, lowerBound(key, birth, plannedEvidence, intervals[index - 1], combo), menGap)
      const end = secondJE && prior ? shiftBeijingDate(prior.date, 10)
        : consistent && combo === 'Quad' && index < 4 ? shiftBeijingDate(monthAnchor(birth, index === 3 ? 25 : 6), -1)
        : key === 'MenA' ? shiftBeijingDate(monthAnchor(birth, 24), -1)
        : key === 'BCG' ? shiftBeijingDate(monthAnchor(birth, 48), -1) : null
      const liveGap = live.includes(key) && history.some(row => !row.invalidDate && live.includes(row.product ?? '') && row.date <= today && shiftBeijingDate(row.date, 28) > later(today, earliest))
      const possibleMatch = unknown.some(row => {
        const name = row.vaccineName?.trim() ?? ''
        if (/肺炎|轮状|水痘|流感疫苗|EV.?71|手足口/i.test(name)) return false
        if (/流脑/.test(name)) return key === 'MenA' || key === 'MenAC'
        if (/乙脑|甲肝/.test(name)) return name.includes(title.slice(0, 2))
        return true
      })
      let reason = conflict || (possibleMatch ? '有未识别的疫苗，请先核实接种史' : '')
      if (key === 'MMR' && birth < '2019-10-01') reason = '需按出生队列核实含麻疹、腮腺炎及风疹成分接种史'
      if (choice) reason = '请核实减毒或灭活方案，后续按实际剂型展开'
      if (key === 'BCG' && age.months >= 3) reason = '补种前需门诊核实筛查结果'
      if (key === 'MenAC' && menA.length < 2 && age.months >= 24) reason = '请核实 A 群接种史及补种安排'
      if (liveGap) reason = '近期有注射类减毒活疫苗记录，请核实间隔'
      if (key === 'DTaP' && !consistent && index < 4) reason = '联合疫苗衔接请按说明书向门诊核实'
      if (combo === 'Penta' && index < 4 && later(today, earliest) >= monthAnchor(birth, index < 3 ? 6 : 19)) reason = '请向门诊核实五联后续安排'
      if (key === 'Polio' && !consistent && evidence.some(entry => entry.product === 'Penta')) reason = '请核实后续脊灰方案'
      if (override && (override.date < earliest || (end && override.date > end))) reason = '医生安排与程序窗口不一致，请核实'
      if (age.months >= 84 || (end && later(today, earliest) > end)) reason = '超出本程序适用范围，请咨询门诊'
      if (fact) reason = ['Penta', 'Quad'].includes(fact.product) ? '联合疫苗已覆盖' : '已记录'
      const date = fact?.date ?? earliest
      plannedEvidence.push(fact ?? { id: `projected:${itemKey}`, date: earliest, product: combo ?? (key as Product) })
      const status = fact ? 'covered' : reason ? 'review' : projected ? 'projected' : date > today ? 'upcoming' : 'check'
      return {
        itemKey, title: `${choice ? title.split(' ·')[0] : title} · 第 ${index + 1} 剂`,
        month, date, earliest: projected || reason ? null : earliest, end,
        status, reason: reason || (projected ? '预计，取决于前序实际接种' : status === 'check' ? '请核对接种证，未记录不代表未接种' : '常规参考节点'),
        fact, override, quad: consistent && combo === 'Quad' && index < 4,
        section: rule.section, version: rule.version,
      }
    })
  }).sort((left, right) => left.date.localeCompare(right.date))
  return { birth, today, age, items, history, source, version: active[0]?.version ?? version }
}
