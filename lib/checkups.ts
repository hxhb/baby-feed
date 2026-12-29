import { calendarAge, monthAnchor, shiftBeijingDate } from './beijing-date.ts'
import { isWriteVersion } from './write-version.ts'

export const checkupSource = 'https://www.nhc.gov.cn/ewebeditor/uploadfile/2017/03/20170329103413888.pdf#page=33'
export const visitMonths = [3, 6, 8, 12, 18, 24, 30, 36, 48, 60, 72]
export type CareProfile = { dischargeDate: string | null; dueDate: string | null; premature: boolean }
type Audit = { updatedAt?: string; updatedByLabel?: string }
type Visit = Audit & { visitKey: string; date: string }
type Result = Audit & { itemKey: string; date: string; pending: boolean; resultValue?: string | null; unit?: string | null }

export function checkupSchedule(birth: string, discharge: string | null, visits: Visit[] = [], results: Result[] = []) {
  if (!calendarAge(birth, birth)) return []
  const day = (offset: number) => shiftBeijingDate(birth, offset)
  const anchor = (month: number) => monthAnchor(birth, month)
  const nodes = [
    { visitKey: 'home', title: '新生儿家庭访视', start: discharge, end: discharge ? shiftBeijingDate(discharge, 7) : null,
      focus: '带好出院资料，核对新生儿筛查与接种。请医生观察喂养、黄疸、脐部和排泄。' },
    { visitKey: 'full', title: '满月随访', start: day(28), end: day(30),
      focus: '测量体重、身长和头围，核对黄疸、喂养、睡眠和大小便情况。' },
    ...visitMonths.map(month => ({
      visitKey: `month:${month}`, title: `${month >= 36 ? `${month / 12} 周岁` : `${month} 月龄`}儿保`,
      start: anchor(month), end: shiftBeijingDate(anchor(month + (month >= 48 ? 12 : 1)), -1),
      focus: month === 3 ? '回顾吃奶和睡眠，观察抬头、追视和对声音的反应。'
        : month === 6 ? '带上生长记录，讨论辅食准备、铁摄入、补剂成分与翻身抓握。'
        : month === 8 ? '讨论辅食质地、出牙清洁、坐姿与双手探索，核对本阶段血检。'
        : month === 12 ? '回顾进食、手势交流和移动能力，询问乳牙护理。'
        : month < 48 ? '带上近期饮食和患病记录，讨论语言、运动、自理和口腔护理。'
        : '回顾膳食、活动、入园适应和口腔健康，核对视力和血检。',
    })),
  ]
  return nodes.map(node => {
    const month = node.visitKey.startsWith('month:') ? Number(node.visitKey.slice(6)) : 0
    const items = []
    function item(itemKey: string, title: string, start = node.start, end = node.end) {
      const result = results.find(entry => entry.itemKey === itemKey) ?? null
      return { itemKey, title, start, end, result, outside: !!result && !!start && !!end && (result.date < start || result.date > end) }
    }
    if (month) {
      items.push(item(`growth:${month}`, '体格检查与生长评估'), item(`development:${month}`, '心理行为发育评估'))
      if ([6, 12, 24, 36].includes(month)) items.push(item(`hearing:${month}`, '听力筛查'))
      if (month === 6 || month === 8) items.push(item('blood:6-8', '血常规或血红蛋白 · 6～8 月龄共一次', anchor(6), shiftBeijingDate(anchor(9), -1)))
      if ([18, 30].includes(month) || month >= 48) items.push(item(`blood:${month}`, '血常规或血红蛋白'))
      if (month >= 48) items.push(item(`vision:${month}`, '视力筛查'))
    } else if (node.visitKey === 'home') {
      items.push(item('screening', '核对新生儿疾病筛查', birth, node.end))
    } else items.push(item('growth:full', '体格检查与生长测量'))
    const visit = visits.find(entry => entry.visitKey === node.visitKey) ?? null
    return { ...node, items, visit, month: node.start ? calendarAge(birth, node.start)?.months ?? 0 : 0 }
  })
}

export type Checkup = ReturnType<typeof checkupSchedule>[number]

function validDay(value: unknown): value is string {
  return typeof value === 'string' && !!calendarAge(value, value)
}

function optionalText(value: unknown, limit: number) {
  return value == null || (typeof value === 'string' && value.length <= limit)
}

export const measurements = [
  { field: 'weight', type: 'WEIGHT', label: '体重', unit: 'kg', max: 100 },
  { field: 'height', type: 'HEIGHT', label: '身长 / 身高', unit: 'cm', max: 200 },
  { field: 'headCircumference', type: 'CUSTOM', label: '头围', unit: 'cm', max: 100 },
] as const

export type MeasurementField = typeof measurements[number]['field']

export function changedVisitReadings(
  initial: Partial<Record<MeasurementField, string>>,
  values: Partial<Record<MeasurementField, string>>,
) {
  const changes: Partial<Record<MeasurementField, number>> = {}
  for (const { field } of measurements) {
    const raw = values[field]?.trim()
    if (!raw) continue
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) continue
    const prevRaw = initial[field]?.trim()
    const prev = prevRaw ? Number(prevRaw) : NaN
    if (parsed !== prev) changes[field] = parsed
  }
  return changes
}

export function parseCheckupWrite(data: Record<string, unknown>) {
  const { action, dischargeDate, dueDate, premature, key, date, pending = false, expectedUpdatedAt } = data
  if (action === 'profile') {
    if ((dischargeDate !== null && !validDay(dischargeDate)) || (dueDate !== null && !validDay(dueDate)) ||
      typeof premature !== 'boolean' || (!premature && dueDate)) return null
    return { action, profile: { dischargeDate, dueDate, premature } } as const
  }
  if (expectedUpdatedAt != null && !isWriteVersion(expectedUpdatedAt)) return null
  if (action === 'note' && typeof key === 'string') {
    const { questions, facility, advice, followup, reviewedOn } = data
    if (!optionalText(questions, 1000) || !optionalText(facility, 100) || !optionalText(advice, 1000) ||
      (followup != null && !validDay(followup)) || (reviewedOn != null && !validDay(reviewedOn))) return null
    const text = (value: unknown) => typeof value === 'string' ? value.trim() || null : value === null ? null : undefined
    return { action, key, date: null, expectedUpdatedAt, note: {
      questions: text(questions), facility: text(facility), advice: text(advice),
      followup: text(followup), reviewedOn: text(reviewedOn),
    } } as const
  }
  if ((action !== 'visit' && action !== 'result') || typeof key !== 'string' ||
    (date !== null && !validDay(date)) || typeof pending !== 'boolean' || (action === 'visit' && pending)) return null
  if (action === 'result') {
    if (!optionalText(data.resultValue, 100) || !optionalText(data.unit, 30)) return null
    const resultValue = typeof data.resultValue === 'string' ? data.resultValue.trim() || null : data.resultValue === null ? null : undefined
    const unit = typeof data.unit === 'string' ? data.unit.trim() || null : data.unit === null ? null : undefined
    if (pending && (resultValue || unit)) return null
    return { action, key, date, pending, expectedUpdatedAt, resultValue: pending ? null : resultValue,
      unit: pending ? null : unit } as const
  }
  const readings: Partial<Record<MeasurementField, number>> = {}
  const expectedReadingUpdatedAt: Partial<Record<MeasurementField, string | null>> = {}
  if (data.expectedReadingUpdatedAt !== undefined) {
    const versions = data.expectedReadingUpdatedAt
    if (!versions || typeof versions !== 'object' || Array.isArray(versions)) return null
    for (const [field, version] of Object.entries(versions)) {
      if (!measurements.some(entry => entry.field === field) || (version !== null && !isWriteVersion(version))) return null
      expectedReadingUpdatedAt[field as MeasurementField] = version
    }
  }
  for (const { field, max } of measurements) {
    const value = data[field]
    if (value == null) continue
    if (!date || typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > max) return null
    readings[field] = value
  }
  return { action, key, date, readings, expectedUpdatedAt, expectedReadingUpdatedAt } as const
}

export function validateCareDate(input: NonNullable<ReturnType<typeof parseCheckupWrite>>, birth: string, today: string, nodes: Checkup[]) {
  if (input.action === 'profile') {
    const { dischargeDate, dueDate } = input.profile
    if (dischargeDate && (dischargeDate < birth || dischargeDate > today)) return '出院日应在出生日至今天之间'
    if (dueDate && (dueDate <= birth || dueDate > monthAnchor(birth, 6))) return '请核对早产宝宝的预产期'
    return null
  }
  const { action, key, date } = input
  const target = action !== 'result' ? nodes.find(node => node.visitKey === key)
    : nodes.flatMap(node => node.items).find(item => item.itemKey === key)
  if (!target) return '未找到儿保项目'
  if (action === 'note') {
    if (input.note.followup && (input.note.followup < birth || input.note.followup > '2100-12-31')) return '复查日期不能早于出生日期'
    if (input.note.reviewedOn && (input.note.reviewedOn < birth || input.note.reviewedOn > today)) return '请核实实际复查日期'
    return null
  }
  if (!date) return null
  if (date < birth || date > today) return '仅可记录已发生的日期'
  if (target.start && target.start > today && action === 'visit' && key !== 'home') return '尚未进入该随访阶段，请核对所选节点'
  if (action === 'result' && target.start && date < target.start && key !== 'screening') return '请核对检查所属的月龄窗口'
  if (action === 'result' && key === 'blood:6-8' && target.start && target.end &&
    (date < target.start || date > target.end)) return '请核实血检所属的月龄窗口'
  return null
}

export function visitsForMonth(nodes: Checkup[], birth: string, month: number) {
  const start = monthAnchor(birth, month)
  const next = monthAnchor(birth, month + 1)
  return nodes.filter(node => node.start === null ? month === 0 :
    node.start < next && (node.end ?? node.start) >= start && (node.month === month || node.visitKey === 'full' || node.visitKey === 'home'))
}
