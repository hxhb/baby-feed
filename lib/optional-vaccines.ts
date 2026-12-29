import { calendarAge, monthAnchor, shiftBeijingDate } from './beijing-date.ts'
import { products } from './vaccine-rules.ts'
import type { vaccinePlan } from './vaccine-plan.ts'

export const preferences = ['未决定', '有意接种', '已开始', '暂不考虑', '需咨询', '已完成'] as const
export const optionalCodes = ['PCV13CRM', 'RV5', 'Hib', 'VarV', 'IIV', 'EV71'] as const
const catalogue = 'https://wsjkw.zhoukou.gov.cn/sitesources/wsjkwyh/upload/dd222fec2c96300b2f7601d9d961a172/1728443215872.pdf#page=12'
const national = 'https://www.yuexiu.gov.cn/ggfw/ztfw/yl/ylxx/content/post_9427091.html'
type Code = typeof optionalCodes[number]
const details: Record<Code, [string, RegExp, string]> = {
  PCV13CRM: ['仅适用于 CRM197 单载体常规婴儿程序，参考 2、4、6 月龄及 12～15 月龄加强。其他载体或迟种另核实。', /肺炎|PCV/i, catalogue],
  RV5: ['五价口服制剂共 3 剂，首剂 6～12 周龄，间隔 4～10 周，末剂不晚于 32 周龄。', /轮状|RV5/i, catalogue],
  Hib: ['Hib 单苗按起始年龄和厂家核实，联合疫苗也含 Hib。已有联合记录时先核实，不重复安排。', /Hib|嗜血|五联|四联/i, 'https://www.nanchong.gov.cn/jkzx/jkjy/mygh/t_1751074.html'],
  VarV: ['水痘减毒活疫苗，满 12 月龄起核对接种证，第二剂按当地程序。', /水痘|VarV/i, national],
  IIV: ['满 6 月龄后按流行季核对灭活流感疫苗。初次接种可能需两剂，间隔至少 4 周。历年接种史和剂型须先核实。', /流感|IIV/i, national],
  EV71: ['EV71 灭活疫苗，满 6 月龄起共两剂，间隔一个月。年龄上限依具体说明书。', /EV.?71|手足口/i, 'https://cdc.fuzhou.gov.cn/zz/ddgz/jkjy/mygh/202502/t20250226_4981150.htm'],
}

export function optionalReferenceStart(birth: string, code: Code) {
  if (code === 'RV5' || code === 'PCV13CRM') return shiftBeijingDate(birth, 42)
  return monthAnchor(birth, code === 'Hib' ? 2 : code === 'VarV' ? 12 : 6)
}

export function optionalPlan(plan: ReturnType<typeof vaccinePlan>, choices: { product: string; preference: string }[]) {
  const { birth, age, today, history } = plan
  if (!age || age.months >= 84) return []
  const month = (value: number) => monthAnchor(birth, value)
  const day = (value: number) => shiftBeijingDate(birth, value)
  return optionalCodes.map(code => {
    const [description, matches, source] = details[code]
    const records = history.filter(row => row.vaccineProduct === code || (code === 'Hib' && row.components.includes('Hib')) ||
      (!row.product && matches.test(row.vaccineName ?? '')))
    const evidence = records.filter(row => !!row.product && !row.productConflict && !row.invalidDate && !!row.vaccineDoseNumber && row.vaccineKind !== 'emergency')
    const preference = choices.find(choice => choice.product === code)?.preference ?? (evidence.length ? '已开始' : '未决定')
    const last = evidence.at(-1)?.date
    const count = evidence.length
    const ambiguous = records.length !== count || evidence.some((entry, index) =>
      entry.vaccineDoseNumber !== index + 1 ||
      (index > 0 && entry.date === evidence[index - 1].date))
    let review = ambiguous
    let start = ''
    let end = ''
    let note = description
    if (code === 'RV5') {
      start = last ? shiftBeijingDate(last, 28) : optionalReferenceStart(birth, code)
      end = last ? [day(224), shiftBeijingDate(last, 70)].sort()[0] : day(84)
      review ||= count >= 3 || evidence.some((row, index) => index === 0 ? row.date < day(42) || row.date > day(84)
        : row.date < shiftBeijingDate(evidence[index - 1].date, 28) || row.date > shiftBeijingDate(evidence[index - 1].date, 70))
    } else if (code === 'PCV13CRM') {
      start = count === 0 ? optionalReferenceStart(birth, code) : count === 3 ? month(12) : shiftBeijingDate(last!, 28)
      end = count === 0 ? shiftBeijingDate(month(7), -1) : count === 3 ? shiftBeijingDate(month(16), -1) : [shiftBeijingDate(last!, 56), shiftBeijingDate(month(7), -1)].sort()[0]
      review ||= count >= 4 || evidence.some((entry, index) => entry.date < day(42) ||
        (index < 3 && entry.date >= month(7)) || (index > 0 && index < 3 &&
          (entry.date < shiftBeijingDate(evidence[index - 1].date, 28) || entry.date > shiftBeijingDate(evidence[index - 1].date, 56))))
    } else if (code === 'Hib') {
      const initial = calendarAge(birth, evidence[0]?.date ?? today)?.months ?? 0
      const basic = initial < 6 ? 3 : initial < 12 ? 2 : 1
      note += ` 当前起始年龄对应常见基础程序为 ${basic} 剂，请核对厂家与加强安排。`
      start = last ? monthAnchor(last, 1) : optionalReferenceStart(birth, code)
      end = shiftBeijingDate(month(60), -1)
      review ||= count >= basic || evidence.some((row, index) => row.product !== 'Hib' || row.date < month(2) ||
        (index > 0 && row.date < monthAnchor(evidence[index - 1].date, 1)))
    } else if (code === 'VarV') {
      start = optionalReferenceStart(birth, code)
      review ||= !!last ||
        history.some(row => !row.invalidDate && ['JEL', 'HepAL', 'MMR'].includes(row.product ?? '') && row.date <= today && shiftBeijingDate(row.date, 28) > today)
    } else if (code === 'IIV') {
      start = optionalReferenceStart(birth, code)
      review ||= !!last
      if (last) note += ` 上次记录 ${last}，请核对当季安排。`
    } else {
      start = last ? monthAnchor(last, 1) : optionalReferenceStart(birth, code)
      end = shiftBeijingDate(month(72), -1)
      review ||= count >= 2 || (!!last && last < month(6))
    }
    const expired = end && (today > end || start > end)
    const paused = ['暂不考虑', '已完成', '需咨询'].includes(preference)
    const status = expired ? '超出参考窗口，请咨询门诊' : review || preference === '需咨询' ? '请核实产品、剂次与后续安排'
      : paused ? '已暂停推荐' : start > today ? '尚未到参考年龄或间隔' : '可向门诊核对'
    const bookingKey = `optional:${code}:${count + 1}`
    return { code, title: products[code][0], preference, regional: false, note, status, bookingKey, source,
      evidence: evidence.map(row => ({ id: row.id, date: row.date, product: row.product })), ambiguous,
      start: review || paused || expired ? null : start, end: end || null,
      active: ['有意接种', '已开始'].includes(preference) }
  })
}
