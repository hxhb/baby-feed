import type { Checkup } from './checkups.ts'

export const checkupPreparationSources = {
  care: {
    title: '国家基本公共卫生服务规范（第三版）',
    url: 'https://www.quannan.gov.cn/qnxxxgk/wsjkxx/202407/612297e5bb2e45f09d5bcead921dcf60/files/aaab9794374040d990b32a76cce984e5.pdf#page=33',
  },
  development: {
    title: '婴幼儿早期发展服务指南（试行）',
    url: 'https://app.www.gov.cn/govdata/gov/202502/09/524439/article.html',
  },
} as const

const visitTopics = {
  home: {
    attention: '准备出院小结、出生测量及筛查结果，记录近几天吃奶、尿布、黄疸和脐部变化。',
    questions: ['宝宝的吃奶、尿布和体重变化需要怎样继续观察？', '黄疸和脐部怎样护理？哪些变化应尽快联系医生？', '新生儿筛查结果和下次满月随访怎么核对？'],
  },
  full: {
    attention: '将出生时与满月的体重、身长和头围一起比较，记录睡眠、吐奶和照护中的困难。',
    questions: ['这段时间的生长趋势怎样，喂养有哪些需要调整的地方？', '宝宝的睡眠、大小便和吐奶情况有什么需要关注？', '清醒时怎样安全地和宝宝互动、练习俯卧？'],
  },
  'month:3': {
    attention: '带上近期喂养、睡眠和生长记录，回顾清醒时抬头、追视、回应声音及亲子交流的表现。',
    questions: ['身长、体重和头围的变化怎么看，需要调整喂养吗？', '在家怎样观察抬头、追视和回应声音，并安全陪宝宝玩？', '有哪些表现需要早点联系儿保医生？'],
  },
  'month:6': {
    attention: '结合生长曲线回顾奶量和辅食准备情况，讨论含铁食物、补剂成分，以及翻身、抓握和坐姿探索。',
    questions: ['宝宝的生长趋势怎样？辅食准备、铁摄入和补剂成分需要怎么核对？', '在家怎样根据宝宝的实际能力练习翻身、抓握或坐姿互动？'],
  },
  'month:8': {
    attention: '记录宝宝接受不同辅食质地的情况，以及出牙、手部操作、自主移动和口腔清洁情况。',
    questions: ['现在的食物质地、种类和奶量是否适合宝宝？', '怎样在家支持坐姿、移动和双手探索，同时做好防跌落和乳牙清洁？'],
  },
  'month:12': {
    attention: '回顾周岁前的生长、奶与家庭餐食衔接，以及自主进食、手势、声音和移动表现。',
    questions: ['宝宝这一年的生长趋势怎样，接下来怎样安排餐食和奶类？', '宝宝用手势、声音表达需求和尝试站走的情况，有什么适合的互动建议？', '听力筛查记录和乳牙护理有哪些需要核对的地方？'],
  },
  'month:18': {
    attention: '记录日常自主行走、语言表达、自主进食和情绪变化，带上近期膳食及已有血检报告。',
    questions: ['目前的膳食、奶类和生长趋势应该怎么回顾？', '宝宝走路、说话或表达需求的情况，在家可以怎样支持？', '本次血检安排或已有结果需要怎样核对？'],
  },
  'month:24': {
    attention: '带上两岁前后的生长和听力资料，记录孩子表达需求、跑跳、自理和与同伴互动的情况。',
    questions: ['孩子的体重、身高变化和饮食节奏有什么需要注意？', '语言、听力和动作交流方面，需要怎样继续观察和陪伴？', '如何支持孩子自己吃饭、穿衣和尝试如厕，又不增加压力？'],
  },
  'month:30': {
    attention: '回顾近期饮食、排便、睡眠与口腔情况，记录跑跳、表达、情绪及自主生活的变化。',
    questions: ['孩子近期挑食、排便或睡眠情况，需要怎样调整日常安排？', '如何支持孩子的表达、运动和自理，同时照顾情绪？', '这阶段的血检记录如何解读，需要按医嘱做什么跟进？'],
  },
  'month:36': {
    attention: '准备入园前后的生活记录，关注听力、语言、运动、情绪、口腔及集体生活适应。',
    questions: ['三岁阶段的生长和听力筛查结果如何核对？', '孩子的交流、自理和同伴互动，有哪些适合在家练习的活动？', '入园前的作息、刷牙和安全习惯，哪些需要重点准备？'],
  },
  'month:48': {
    attention: '带上入园后的膳食、活动和患病记录，关注体格变化、视力、口腔和集体生活适应。',
    questions: ['这一年的身高、体重趋势怎样，家庭膳食和活动需要调整吗？', '已有视力与血检报告怎么看，是否有医生建议的后续安排？', '孩子在园内的运动、交流或睡眠问题，哪些值得继续观察？'],
  },
  'month:60': {
    attention: '回顾一年中户外活动、饮食、睡眠、用眼和刷牙情况，带上已完成的检查报告。',
    questions: ['目前的生长曲线、活动和膳食安排是否需要调整？', '视力、口腔和血检结果有哪些需要进一步关注的地方？', '孩子的情绪表达和同伴交往，可以怎样在家支持？'],
  },
  'month:72': {
    attention: '结合入学准备回顾早餐、作息、运动、用眼与换牙护理，核对年度检查和接种记录。',
    questions: ['入学前的生长、视力和已有血检报告，需要怎样核对？', '换牙前后怎样做好口腔清洁，有哪些需要询问牙科的情况？', '学校和家庭的饮食、睡眠、活动与后续健康管理应怎样衔接？'],
  },
} as const

export function sharedBloodPreparation(node: Pick<Checkup, 'items'>) {
  const item = node.items.find(entry => entry.itemKey === 'blood:6-8')
  if (!item) return null
  if (item.outside) return {
    status: 'review' as const,
    attention: '6～8 月龄血检共一次。已有记录日期需核对，请带既有报告与医生确认所属阶段，不自行补检。',
    question: '这份血检报告能否对应 6～8 月龄阶段，接下来按您的建议怎么安排？',
  }
  if (item.result?.pending) return {
    status: 'pending' as const,
    attention: '6～8 月龄血检已登记，结果待出。同一阶段共一次，不因查看不同月龄而重复检查。',
    question: '血检结果什么时候能拿到，拿到后应该怎样核对？',
  }
  if (item.result) return {
    status: 'recorded' as const,
    attention: `6～8 月龄血检已有记录（${item.result.date}），共用同一份结果，带既有报告回顾即可，不因月龄变化重复安排。`,
    question: '这份已完成的血检报告应该怎样理解，之后有哪些日常观察建议？',
  }
  return {
    status: 'unrecorded' as const,
    attention: '6～8 月龄血检共一次，目前暂无录入。先核对既有报告和医生安排，未记录不代表没做。',
    question: '这个阶段是否已做过血检？如果还没做，应怎样和您确认安排？',
  }
}

export function checkupPreparation(node: Pick<Checkup, 'visitKey' | 'focus' | 'items' | 'visit'>) {
  if (!Object.hasOwn(visitTopics, node.visitKey)) return null
  const topic = visitTopics[node.visitKey as keyof typeof visitTopics]
  const blood = sharedBloodPreparation(node)
  const messages = [node.focus, topic.attention]
  if (blood) messages.push(blood.attention)
  if (!blood && node.items.some(item => item.result && !item.outside && !item.result.pending)) {
    messages.push('已做项目可带上既有结果回顾，不因这份提示自行重复检查。')
  }
  const questions: string[] = [...topic.questions]
  if (blood) questions.push(blood.question)
  if (node.visitKey === 'month:6') messages.push('听力筛查的安排或已有结果也可一并核对。')
  const sources = node.visitKey === 'month:48' || node.visitKey === 'month:60' || node.visitKey === 'month:72'
    ? [checkupPreparationSources.care] : [checkupPreparationSources.care, checkupPreparationSources.development]
  return { attention: messages, questions, sources, completed: !!node.visit }
}
