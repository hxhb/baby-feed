import { getBeijingDateStr, shiftBeijingDate } from './beijing-date.ts'
import { guideCode, type VaccineTopic } from './vaccine-guide.ts'

type Memo = { id: string; title: string; content?: string | null; scheduledAt: Date | string; completed: boolean; updatedAt?: Date | string }
type Link = { id: string; itemKey: string }

const vaccineText = /疫苗|预防针|接种|打针|第[一二三四五六七八九十\d/]+[针剂]|五联|四联|百白破|麻腮风|卡介苗|脊灰|流脑|轮状|肺炎球菌|EV71|Hib/i
const careHeading = /儿保|访视|随访|体检|血检|筛查|复查|月龄指南|亲子互动|喂养|补剂|常见问题|家庭防护|发育观察|就诊摘要/
const familyVaccineIntent = /预约.{0,16}(疫苗|接种|打针)|(?:计划|安排).{0,12}(接种|打针)|去接种|去打针|第[一二三四五六七八九十\d/]+[针剂]|接种.*疫苗/

function expandTopicComponents(topic: VaccineTopic): string[] {
  switch (topic) {
    case 'Penta': return ['DTaP', 'Polio', 'Hib']
    case 'Quad': return ['DTaP', 'Hib']
    case 'IPV': case 'bOPV': return ['Polio']
    case 'JEL': case 'JEI': return ['JE']
    case 'HepAL': case 'HepAI': return ['HepA']
    default: return [topic]
  }
}

export function vaccineAgenda(memos: Memo[], links: Link[]) {
  const rows = memos.flatMap(memo => {
    const keys = links.filter(entry => entry.id === memo.id).map(entry => entry.itemKey)
    const text = `${memo.title}\n${memo.content ?? ''}`
    const topics = [...new Set(text.split(/\s+\+\s+|，|；|\n|＋|、(?!C)/i).map(guideCode).filter((code): code is VaccineTopic => !!code))]
    const explicitVaccineTitle = vaccineText.test(memo.title.replace(/接种证|接种史|接种记录|接种情况/g, ''))
    if (!keys.length && !explicitVaccineTitle && (careHeading.test(memo.title) || !familyVaccineIntent.test(memo.content ?? ''))) return []
    const date = getBeijingDateStr(memo.scheduledAt)
    return [{ id: memo.id, title: memo.title, scheduledAt: new Date(memo.scheduledAt).toISOString(), updatedAt: memo.updatedAt ? new Date(memo.updatedAt).toISOString() : undefined,
      completed: memo.completed, date, topics, keys, consultation: /咨询|询问/.test(memo.title) }]
  }).sort((left, right) => left.scheduledAt.localeCompare(right.scheduledAt))
  const componentMap = new Map(rows.map(row => [row.id, new Set(row.topics.flatMap(expandTopicComponents))]))
  return rows.map(row => {
    const components = componentMap.get(row.id)!
    return {
      ...row, conflict: !row.completed && !row.consultation && rows.some(other =>
        other.id !== row.id && !other.completed && !other.consultation &&
        [...(componentMap.get(other.id) ?? [])].some(component => components.has(component)) &&
        other.date >= shiftBeijingDate(row.date, -14) && other.date <= shiftBeijingDate(row.date, 14)),
    }
  })
}
