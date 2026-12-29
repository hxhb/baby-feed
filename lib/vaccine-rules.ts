export const source = 'https://www.ndcpa.gov.cn/jbkzzx/c100014/common/content/content_2073005020766703616.html'
export const version = '中国大陆 · 国家免疫规划 2026'
export const quadSource = 'https://www.biokangtai.com/upload/download/无细胞百白破b型流感嗜血杆菌联合疫苗说明书2025.pdf'

export const products = {
  PCV13CRM: ['13价肺炎球菌结合疫苗（CRM197 单载体）'],
  RV5: ['口服五价轮状病毒疫苗', '五价轮状疫苗', '5价轮状病毒疫苗', '五价轮状病毒疫苗'],
  VarV: ['水痘减毒活疫苗', '水痘疫苗'],
  IIV: ['灭活流感疫苗', '流感灭活疫苗'],
  EV71: ['EV71 灭活疫苗', 'EV71疫苗'],
  HepB: ['乙肝疫苗', '乙肝', '乙肝(酿酒酵母)', '重组乙型肝炎疫苗(酿酒酵母)'],
  BCG: ['卡介苗'],
  IPV: ['脊灰灭活疫苗', '脊灰灭活'],
  bOPV: ['二价脊灰减毒活疫苗', '脊灰减毒活疫苗'],
  DTaP: ['百白破疫苗', '百白破'],
  Penta: ['五联疫苗', '五联', 'DTaP-IPV/Hib', 'DTaP-IPV-Hib', '潘太欣', 'Pentaxim'],
  Quad: ['四联疫苗', '四联', 'DTaP-Hib', 'DTaP/Hib', '无细胞百白破b型流感嗜血杆菌联合疫苗'],
  Hib: ['Hib 疫苗', 'Hib疫苗'],
  MMR: ['麻腮风疫苗', '麻腮风'],
  JEL: ['乙脑减毒活疫苗', 'JE-L', '乙脑(减毒)'],
  JEI: ['乙脑灭活疫苗', 'JE-I'],
  MenA: ['A群流脑多糖疫苗', 'MPSV-A'],
  MenAC: ['A群C群流脑多糖疫苗', 'MPSV-AC', 'AC群流脑多糖疫苗'],
  HepAL: ['甲肝减毒活疫苗', 'HepA-L'],
  HepAI: ['甲肝灭活疫苗', 'HepA-I'],
}
export type Product = keyof typeof products
export const productCodes = Object.keys(products) as Product[]
export function isProduct(code: unknown): code is Product {
  return typeof code === 'string' && Object.hasOwn(products, code)
}

export function candidateProduct(name: string) {
  const normalize = (value: string) => value.normalize('NFKC').replace(/\s/g, '').toLowerCase()
  const normalized = normalize(name)
  return productCodes.find(code => [code, ...products[code]].some(alias => normalize(alias) === normalized))
}

export const programs = {
  HepB: { title: '乙肝', section: '一', months: [0, 1, 6], intervals: ['28d', '60d'] },
  BCG: { title: '卡介苗', section: '二', months: [0], intervals: [] },
  Polio: { title: '脊灰', section: '三', months: [2, 3, 4, 48], intervals: ['28d', '28d', '28d'] },
  DTaP: { title: '百白破', section: '四', months: [2, 4, 6, 18, 72], intervals: ['28d', '28d', '6m', '12m'] },
  MMR: { title: '麻腮风', section: '五', months: [8, 18], intervals: ['28d'] },
  JEL: { title: '乙脑 · 减毒', section: '六', months: [8, 24], intervals: ['12m'] },
  JEI: { title: '乙脑 · 灭活', section: '七', months: [8, 8, 24, 72], intervals: ['7d', '1m', '36m'] },
  MenA: { title: 'A 群流脑多糖', section: '八', months: [6, 9], intervals: ['3m'] },
  MenAC: { title: 'AC 群流脑多糖', section: '八', months: [36, 72], intervals: ['36m'] },
  HepAL: { title: '甲肝 · 减毒', section: '九', months: [18], intervals: [] },
  HepAI: { title: '甲肝 · 灭活', section: '十', months: [18, 24], intervals: ['6m'] },
}

export type Program = keyof typeof programs
export function programFamily(key: Program) {
  if (key === 'JEI' || key === 'JEL') return 'JE'
  if (key === 'HepAI' || key === 'HepAL') return 'HepA'
  return key
}
export const programKeys = Object.keys(programs) as Program[]
export function componentsFor(code: Product): (Program | 'Hib')[] {
  switch (code) {
    case 'PCV13CRM': case 'RV5': case 'VarV': case 'IIV': case 'EV71': return []
    case 'Penta': return ['DTaP', 'Polio', 'Hib']
    case 'Quad': return ['DTaP', 'Hib']
    case 'IPV': case 'bOPV': return ['Polio']
    default: return [code]
  }
}

export const rules = programKeys.map(key => ({
  key, source, version, reviewed: true, start: '2026-06-17', end: '9999-12-31',
  bornFrom: '1900-01-01', bornUntil: '9999-12-31',
  depends: key === 'MenAC' ? ['MenA'] : [], ...programs[key],
}))

export function validateRules(pack: typeof rules) {
  for (const rule of pack) {
    if (!rule.reviewed || !rule.source.startsWith('https://') || !rule.section || !rule.version ||
      rule.start > rule.end || rule.bornFrom > rule.bornUntil || rule.months.length !== rule.intervals.length + 1 ||
      rule.intervals.some(value => !/^[1-9]\d*[dm]$/.test(value))) throw new Error('规则缺失审核或来源')
    if (pack.some(other => other !== rule && other.key === rule.key && other.start <= rule.end && rule.start <= other.end &&
      other.bornFrom <= rule.bornUntil && rule.bornFrom <= other.bornUntil))
      throw new Error('规则范围冲突')
    const visit = (name: string, path: string[]) => {
      if (path.includes(name)) throw new Error('规则循环依赖')
      const parent = pack.find(candidate => candidate.key === name && candidate.start <= rule.start && candidate.end >= rule.end)
      if (!parent) throw new Error('缺少依赖')
      parent.depends.forEach(dependency => visit(dependency, [...path, name]))
    }
    visit(rule.key, [])
  }
}
validateRules(rules)
