import { calendarAge } from './beijing-date.ts'

export const abilities = [
  ['roll', '大运动', '翻身', '清醒时在地垫上从两侧展示玩具，让宝宝主动转身。', '换尿布时保持看护，避免高处跌落。'],
  ['sit', '大运动', '坐稳', '在地面近距离陪玩，把大玩具放在前方。', '移开身边尖硬物件。'],
  ['move', '大运动', '自主移动', '在安全地垫上放一件喜欢的玩具，等宝宝自己靠近。', '清理地面小物，固定家具，做好楼梯防护。'],
  ['walk', '大运动', '独立行走', '在平坦开阔处面对面走几步，累了就停。', '检查门窗、热源和水边防护。'],
  ['reach', '精细动作', '主动抓握', '把大而轻的玩具递到手边，等待主动抓取。', '收好电池、磁铁和小零件。'],
  ['transfer', '精细动作', '双手换物', '交替递给宝宝两件大玩具，看看他怎样换手。', '检查玩具能否被拆成小件。'],
  ['draw', '精细动作', '涂画', '陪孩子用粗蜡笔在大纸上画线，轮流添一笔。', '全程陪伴，避免把画笔放入口中。'],
  ['find', '认知', '寻找物品', '把大玩具藏一半，问它在哪里，找到后一起庆祝。', '游戏后收好遮挡物。'],
  ['sort', '认知', '分类', '把大积木按颜色或形状装进不同盒子。', '选择无夹手风险的敞口盒。'],
  ['sound', '语言', '回应发声', '模仿宝宝的发声，停下来等回应。', '避免在耳边突然发出大声响。'],
  ['word', '语言', '说出有意义的词', '顺着孩子的视线说出物品名称，扩成短句。', '交流时放下屏幕，留意周围环境。'],
  ['story', '语言', '讲述经历', '一起回忆今天的趣事，轮流说出先后顺序。', '尊重孩子不愿继续讲述的信号。'],
  ['smile', '社交情绪', '互动微笑', '微笑等回应，宝宝转头时给他休息时间。', '抱稳头颈，不摇晃。'],
  ['share', '社交情绪', '轮流游戏', '在地上轮流滚大球，说出轮到谁。', '选远离道路和楼梯的地方。'],
  ['feelings', '社交情绪', '表达感受', '给绘本角色的情绪起名字，再听孩子怎么说。', '先安抚情绪，再讨论安全的表达方式。'],
] as const

type Observation = { id: string; skill: string; date: string; description: string; updatedAt?: string; updatedByLabel?: string }

export function observations(birth: string, today: string, records: Observation[]) {
  const seen = new Set<string>()
  return [...records].sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id)).map(record => {
    const age = record.date <= today ? calendarAge(birth, record.date) : null
    const first = !!age && !seen.has(record.skill)
    if (age) seen.add(record.skill)
    return { ...record, age, first, title: abilities.find(entry => entry[0] === record.skill)?.[2] ?? record.skill }
  }).reverse()
}

export type ObservationReport = { babyId: string; records: ReturnType<typeof observations> }
