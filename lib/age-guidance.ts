import { calendarAge, monthAnchor } from './beijing-date.ts'
import { checkupSource, type CareProfile } from './checkups.ts'
import { olderTheme } from './older-guides.ts'

export const guideVersion = '2026-12-22'
export const guidancePolicy = {
  region: '中国大陆',
  ageRange: '出生至未满 7 周岁',
  version: guideVersion,
  sourceCheckedOn: '2026-12-22',
  clinicalReview: '未进行临床审核',
  clinicalReviewer: null,
  scope: '用于家庭观察和就诊准备，不是诊断或个体化处方。',
} as const
export const guideSources = {
  preschool: ['教育部 · 3～6 岁儿童学习与发展指南', 'https://www.moe.gov.cn/srcsite/A06/s3327/201210/t20121009_143254.html'],
  lifestyle: ['国家卫健委 · 儿童饮食、活动与睡眠', 'https://www.nhc.gov.cn/wjw/ylyjs/202412/b3d40e0141834897808ce6c9dce76a60/files/1736390749000_59785.pdf#page=11'],
  care: ['国家卫健委 · 儿童健康管理服务规范', checkupSource],
  play: ['国家卫健委 · 婴幼儿亲子交流与玩耍要点', 'https://www.nhc.gov.cn/wjw/c100378/202502/658e7e4eb5024746b13186ac0f97a27b/files/1741749469666_88130.pdf'],
  feeding: ['国家卫健委 · 婴幼儿辅食添加营养指南', 'https://www.nhc.gov.cn/fzs/c100048/202005/69a4ae35ff314ebbb34d281196a6dc87/files/1733125339160_47351.pdf'],
  teeth: ['国家卫健委 · 全生命周期口腔保健核心信息', 'https://www.nhc.gov.cn/cms-search/downFiles/a9cadf81d81f48f594affe6d88a9d4ce.pdf'],
  family: ['国家卫健委 · 3 岁以下婴幼儿养育风险咨询表', 'https://www.nhc.gov.cn/wjw/c100378/202502/658e7e4eb5024746b13186ac0f97a27b/files/1741749469580_51223.pdf'],
  home: ['国家卫健委 · 居家安全', 'https://www.nhc.gov.cn/xcs/nwwd/202002/a46f71bc82a44693b87a2a8c5c933170.shtml'],
  sleep: ['美国儿科学会 · 婴儿安全睡眠', 'https://www.healthychildren.org/English/ages-stages/baby/sleep/Pages/Preventing-SIDS.aspx'],
  urgent: ['英国 NHS · 婴幼儿紧急就医信号', 'https://www.nhs.uk/baby/health/when-to-get-urgent-medical-help-for-babies-and-children-under-5/'],
  preterm: ['国家卫健委 · 早产儿保健工作规范', 'https://www.nhc.gov.cn/fys/mrgzdt/201703/bd1c0e0d58644bf3b234150cdf5cb4ca.shtml'],
  jaundice: ['英国 NHS · 新生儿黄疸', 'https://www.nhs.uk/conditions/jaundice-in-babies/'],
  spitup: ['美国儿科学会 · 婴儿拍嗝与吐奶', 'https://www.healthychildren.org/English/ages-stages/baby/feeding-nutrition/Pages/Baby-Burping-Hiccups-and-Spit-Up.aspx'],
  sleepRhythm: ['美国儿科学会 · 婴儿睡眠节律', 'https://www.healthychildren.org/English/ages-stages/baby/sleep/Pages/Getting-Your-Baby-to-Sleep.aspx'],
  teething: ['英国 NHS · 萌牙表现与护理', 'https://www.nhs.uk/baby/babys-development/teething/baby-teething-symptoms/'],
  allergy: ['英国 NHS · 婴幼儿食物过敏', 'https://www.nhs.uk/baby/weaning-and-feeding/food-allergies-in-babies-and-young-children/'],
  separation: ['英国 NHS · 分离焦虑', 'https://www.nhs.uk/baby/babys-development/behaviour/separation-anxiety/'],
  emotions: ['英国 NHS · 幼儿情绪与哭闹', 'https://www.nhs.uk/baby/babys-development/behaviour/temper-tantrums/'],
}

type Source = keyof typeof guideSources
const infantIssues = [
  '留意黄疸、吐奶、脐部和吃奶情况。吃奶后清醒时抱稳宝宝，睡觉仍应仰卧平躺；观察尿布、黄疸和精神变化，进食困难或黄疸加重时及时联系医生。',
  '拍嗝、少量吐奶和昼夜节律变化值得观察。白天清醒时自然交流，夜间照护保持安静；不要为减少吐奶垫高睡面，皮肤持续红疹请咨询医生。',
  '有时会更频繁吃奶，也可能开始吃手。回应饥饱信号，观察吞咽、尿布和精神状态，不因吃手就断定奶量不足。',
  '吃奶时可能容易分心，翻身尝试也会增加。选择安静环境回应喂养，避免强迫；不在高处单独放置宝宝，持续拒奶或反复呛咳请咨询医生。',
  '夜醒与流口水可能增多。维持安全睡眠，温柔擦干口周；不通过垫枕、束缚双臂或提前添加辅食来解决夜醒。',
  '出牙不适、咬手或咬玩具时，提供干净、适龄、不可吞入的牙胶。清理小零件；发热或腹泻不要简单归因于出牙。',
  '开始辅食时留意过敏、排便变化和夜醒。少量引入新食物并记录反应；出现呼吸困难立即求助，核对 6～8 月龄血检安排。',
  '认生、长牙和进食节奏变化值得关注。让熟悉的照护者陪伴，不强迫亲近陌生人；已有乳牙就开始清洁，核对本阶段血检。',
  '自主移动和分离时哭闹可能增加。检查地面、家具与楼梯防护，短暂告别并及时回应；有担忧时在儿保随访讨论。',
  '尝试更粗的食物质地和扶站时，特别留意呛咳与跌落。坐稳、全程看护进食，固定家具；反复吞咽困难请咨询医生。',
  '自主进食时弄脏餐桌、拒绝部分食物并不罕见。耐心提供多样软食，不追喂；检查抽屉防夹和家具固定。',
  '可能选择性进食、尝试打开柜门。保持规律餐点，鼓励自己拿勺；收起药品、热饮和小物，准备周岁随访问题。',
  '用手势或哭闹表达情绪时先回应需要。逐步衔接规律三餐与适合的奶类喂养，不强迫进食，记录持续挑食或排便困扰。',
]
const toddlerIssues = [
  '自主移动时容易跌碰，检查家具固定和地面障碍。用手势和简单词回应需要，不要求孩子马上说出完整词句。',
  '反复拿放物品时留意误吞风险。移走电池、磁铁、小零件与药品，提供适合抓握的大件物品。',
  '尝试自己穿衣时可能着急或失去平衡。坐稳后练习，留下足够时间，不因做得慢而责备。',
  '表达不清时可能哭闹。复述孩子想表达的意思，用短句回应；持续担忧听声或语言反应时请咨询儿保。',
  '推拉物品和走路时可能摔倒。避开楼梯、热源和车辆，活动后及时休息补水。',
  '一岁半时自主意愿和情绪可能更强。先保证安全、安抚后再说明规则，核对本次儿保和血检。',
  '受挫时哭喊可能与疲倦、饥饿或表达困难有关。陪伴安静下来，避免打骂或用食物交换情绪。',
  '喜欢探索容器和柜门时注意夹手及误吞。给孩子简单选择，持续拒绝特定食物质地时记录并咨询。',
  '模仿绘本动作时留意周边物品。阅读与吃饭分开，避免边吃边跑跳或逗笑。',
  '理解两步任务有困难时拆开示范。保持环境安全，留出尝试时间，不将完成速度与其他孩子比较。',
  '两岁前后重点回顾语言、听力与进食。发现持续困难或已会能力消失及时请教儿保医生。',
  '坚持自己做或拒绝帮助时提供有限选择。规律安排餐睡，按实际准备程度支持自理。',
  '如厕准备各不相同。出现抗拒时暂停，留意排便困难，卫生间避免湿滑和无人看护。',
  '用涂画表达情绪时选择适龄画材并陪伴。避免将画笔、小配件放入口中。',
  '跨越障碍或跑跳时选择平地。防跌、防烫，运动后坐稳再吃东西。',
  '爱问问题或反复讲述时认真回应，保留无屏幕交流时间。担忧表达或听声反应可向医生咨询。',
  '想独立完成任务却受挫时，帮助孩子开口求助。留意进食、排便和口腔问题，准备随访。',
  '两岁半时可回顾食物多样性、语言与活动。核对儿保血检，补剂仍需按医生方案使用。',
  '分类和收纳时容易接触不适合儿童的用品。锁好清洁剂和药品，使用大件安全材料。',
  '同伴冲突时先确保安全，帮助孩子说出感受。避免强迫分享、打骂或贴标签。',
  '尝试洗漱时成人继续协助刷牙。防滑防烫，避免自行接触清洁用品。',
  '短暂分离时可能不安。用固定告别方式和可预期的接送安排，持续明显困扰时咨询专业人员。',
  '入园前回顾睡眠、饮食、语言和情绪。准备体检问题，尊重孩子对新环境的适应速度。',
  '三岁进入集体生活阶段，留意分离适应、视力、听力和口腔检查。按约定随访，给孩子适应节奏的空间。',
]
const preschoolIssues: [number, string][] = [
  [39, '新环境可能带来分离不安或作息变化。保持告别和接送流程稳定，与照护者交流适应情况。'],
  [42, '合作游戏中的争执先确保安全，再帮助孩子轮流表达。观察疲倦和饥饿，安排规律休息。'],
  [45, '户外探索留意交通、水边和陌生植物。不随意尝食陌生果实，活动后洗手。'],
  [47, '独立整理物品时允许试错。留意视物、睡眠和口腔状况，为年度体检整理问题。'],
  [51, '频繁眯眼或歪头视物、持续睡眠困难等值得记录并咨询专业人员。保持户外活动与规律餐睡。'],
  [55, '追逐和跳跃游戏要选择安全场地，注意休息、防晒和补水。游戏规则不应以体罚执行。'],
  [59, '尝试解决问题时允许失败和求助。剪刀、热源等工具由成人看护，准备下一次年度检查。'],
  [63, '参与备餐和家庭劳动时防烫防割。留意视力、牙齿、睡眠变化，保留自由游戏时间。'],
  [67, '同伴冲突可能带来挫折。听孩子讲经过，练习拒绝不舒服的接触并向可信成人求助。'],
  [71, '入学准备可能带来焦虑或睡眠变化。逐步调整作息，避免超前训练和过量屏幕时间。'],
  [75, '新日程与换牙阶段留意休息、口腔清洁及进食。核对年度体检和接种记录。'],
  [79, '用眼和长时间专注后安排户外活动及休息。持续视物困难或影响生活的疲倦需请专业人员评估。'],
  [83, '关注新环境适应、同伴关系与规律作息。与孩子讨论如何求助，按学校和医生安排跟进健康检查。'],
]

function stageIssues(month: number) {
  return month <= 12 ? infantIssues[month] : month <= 36 ? toddlerIssues[month - 13] : preschoolIssues.find(([end]) => month <= end)?.[1] ?? ''
}

type Stage = {
  month: number
  title: string
  signs: string
  play: string
  food: string
  issues: string
  support: string
  next: string
  reviewed: boolean
  sources: Source[]
}

function stage(month: number, title: string, signs: string, play: string, food: string, support: string, next: string): Stage {
  const sources: Source[] = month >= 36 ? ['care', 'preschool', 'lifestyle', 'teeth', 'home', 'urgent']
    : month >= 13 ? ['care', 'play', 'family', 'lifestyle', 'teeth', 'home', 'urgent', 'preterm', 'emotions', 'separation']
    : ['care', 'play', 'feeding', 'family', 'teeth', 'home', 'sleep', 'urgent', 'preterm', 'sleepRhythm']
  if (month === 0) sources.push('jaundice')
  if (month <= 1) sources.push('spitup')
  if (month >= 4 && month <= 12) sources.push('teething')
  if (month >= 6 && month <= 12) sources.push('allergy', 'separation')
  return { month, title, signs, play, food, issues: stageIssues(month), support, next, reviewed: true, sources }
}

export const stages = [
  stage(0, '熟悉吃奶信号，安排出院访视',
    '宝宝可能短暂注视你的脸，听见熟悉的声音时安静下来。睡醒和吃奶的间隔还会变化。',
    '抱稳头颈，换尿布时让宝宝看见你的脸，轻声描述正在做的事。留出时间让四肢自由活动。',
    '留意寻乳、张嘴等信号，按需喂奶。记下吸吮、吞咽和尿布变化，访视时一起讨论。',
    '轮班照护，让主要照护者有机会连续休息。观察黄疸、脐部和精神状态，准备出院及筛查资料。',
    '出生后 28～30 天安排满月随访，带好出生测量和喂养记录。'),
  stage(1, '回应声音，留出清醒活动时间',
    '宝宝清醒时可能多看你一会儿，听到说话声会有表情或四肢动作。',
    '面对面微笑，模仿宝宝的声音。清醒时在成人持续看护下短暂俯卧，困了就结束。',
    '继续奶类喂养。宝宝停止吸吮或转头时先停一停，观察是否还想吃。',
    '每次换尿布前备齐用品，不让宝宝独自留在高处。家人可以接手拍嗝和安抚。',
    '准备一件颜色鲜明、没有小零件的玩具，供宝宝追视。'),
  stage(2, '一起追视，练习轮流发声',
    '宝宝可能更常向人微笑，视线跟着缓慢移动的脸或物品走。',
    '拿一件大而轻的玩具，在宝宝视线里慢慢左右移动。停下来等宝宝看，再换方向。',
    '喂奶时减少干扰，观察吸吮和呼吸节奏。反复呛咳要请医生评估。',
    '在地垫上陪伴清醒活动，困倦时及时休息。家人交接时说清最近一次吃奶和睡眠时间。',
    '为 3 月龄儿保整理抬头、听声反应、吃奶和生长方面的问题。'),
  stage(3, '观察抬头和双手探索',
    '俯卧时可能尝试抬头看人，仰卧时会把手放在胸前或嘴边。',
    '清醒时在平坦地垫上俯卧，家长趴在对面说话，让宝宝自己尝试抬头。保持口鼻通畅。',
    '奶仍是主要食物。与儿保医生回顾吃奶和增长趋势，不用一顿的奶量评价全天。',
    '出现尝试翻身的迹象就停止束缚双臂的包裹。提醒家人不要把宝宝单独留在沙发上。',
    '清出地面活动区，检查玩具接缝和可拆卸零件。'),
  stage(4, '给翻身和伸手留空间',
    '宝宝可能侧过身体去看东西，伸手碰玩具，或用笑声回应表情。',
    '把容易抓握的大玩具放在身体一侧，换边引导宝宝自己转头和伸手。不要拉手硬拽翻身。',
    '继续回应吃奶和吃饱的信号。对餐桌感兴趣并不能单独说明已经需要添加辅食。',
    '用地垫替代高处活动，移走绳带和小物件。轮流陪玩，给照护者安排短暂休息。',
    '了解辅食准备信号，计划下次儿保要问的营养问题。'),
  stage(5, '观察抓握，提前准备辅食',
    '宝宝可能反复抓、摸或把玩具放到嘴边，也可能在地垫上尝试翻动身体。',
    '提供两件干净、不同质地且不能整件吞入的玩具，每次递一件，等宝宝主动伸手。',
    '以奶类喂养为主。提前了解满 6 月龄后的富铁食物，准备易清洁的餐具和稳定的进食座椅。',
    '统一家人的看护方式，清理硬币、纽扣电池和磁性小件。把热饮放到够不到的位置。',
    '安排 6 月龄儿保，准备接种证、补剂包装和喂养记录。'),
  stage(6, '安排儿保，开始尝试富铁辅食',
    '宝宝可能伸手够物、把玩具从一只手换到另一只手，也会用不同声音和你交流。',
    '清醒时在地垫上放一个容易抓握的玩具，等宝宝伸手。模仿他发出的声音，停一会儿等他回应。',
    '健康足月宝宝满 6 个月后继续喂奶，从少量富铁泥糊食物如肉泥开始。一次引入一种新食物，记录皮疹、呕吐等反应。',
    '进食时让宝宝坐稳，成人全程近距离看护。清理能入口的小零件，家人共同记录新食物反应。',
    '观察是否能接受较稠的泥糊，核对 6～8 月龄血检是否已有记录。'),
  stage(7, '观察吞咽，陪宝宝探索声音',
    '宝宝可能反复敲打物品，听到名字时转头，也可能对陌生人更谨慎。',
    '拿两个轻巧的大杯子，示范轻敲，等宝宝模仿。宝宝紧张时留在熟悉的照护者身边。',
    '在继续喂奶的同时，按接受程度从细泥逐步过渡到柔软碎末。闭嘴转头时暂停，不强迫吃完。',
    '检查地面和矮柜，收好药品和清洁液。让不同照护者知道已经尝试过哪些食物。',
    '准备 8 月龄随访，核对阶段血检和出牙情况。'),
  stage(8, '回顾辅食和出牙，安排随访',
    '宝宝可能对藏起来的脸感兴趣，喜欢坐着探索，或尝试移动到喜欢的物品旁。',
    '用手遮住自己的脸再露出来，观察宝宝是否期待下一次。将玩具放在近处，鼓励自主移动。',
    '逐步丰富蛋、肉和蔬菜等食物，按吞咽能力提供容易压碎的软食。生病时暂停尝试新食物。',
    '在宝宝的视线高度检查尖角、电线和楼梯。离开前简单告别，回来时及时回应。',
    '和家人商量如何从碎末过渡到适合抓握的软食。'),
  stage(9, '尝试自主进食和手势交流',
    '宝宝可能开始模仿挥手、拍手，喜欢寻找部分被遮住的玩具。',
    '让宝宝看着你用小布盖住玩具的一部分，请他找一找。全程陪伴，游戏结束收好布。',
    '继续奶类喂养，尝试能用牙床压碎的软碎块或柔软条状食物。坐稳再吃，避免整粒坚果和圆硬食物。',
    '固定可能倾倒的家具，远离热水和桌布边缘。给宝宝尝试的时间，允许弄脏餐桌。',
    '检查扶站区域，准备一本结实的图画书。'),
  stage(10, '一起指认物品，支持自主移动',
    '宝宝可能听到熟悉物品名称时看向它，也可能扶着稳固家具改变姿势。',
    '边翻书边指出熟悉的人或物，等宝宝看或伸手。移动游戏由宝宝主动发起，不强拉站立。',
    '把家常食材做软，去骨去刺并调整大小。保留食物原味，单独准备宝宝的份量。',
    '检查抽屉防夹和楼梯防护，给宝宝留下爬行路线。家人用相近的词称呼日常物品。',
    '让宝宝在看护下试着拿小勺，准备容易抓握的杯子。'),
  stage(11, '鼓励模仿，为周岁随访做准备',
    '宝宝可能用表情或手势表达想要什么，喜欢反复拿出和放入东西。',
    '和宝宝轮流把大积木放进宽口盒子，边做边说“放进去”“拿出来”，等待他回应。',
    '让宝宝尝试自己拿勺，继续提供多样、熟软且大小合适的食物。吃饭时关掉屏幕。',
    '收好易碎物和小电池，检查厨房、浴室入口。把家人观察到的新表现写下来。',
    '预约 12 月龄儿保，整理听力、进食、口腔和动作方面的问题。'),
  stage(12, '回顾一岁成长，练习简单合作',
    '宝宝可能听懂熟悉的简单请求，用手指或声音表达需要，移动方式也各不相同。',
    '伸手说“请把杯子给我”，等宝宝尝试后回应。用大小不同的安全杯子玩套叠游戏。',
    '逐步适应清淡的家庭膳食，继续适合的奶类喂养。把较硬食物做软切小，坐着吃，成人看护。',
    '检查窗户防护、家具固定和热源。安排固定的共读时间，给照护者轮换休息的机会。',
    '继续支持自主进食和表达，记录周岁随访建议，提前了解 18 月龄儿保。'),
  ...Array.from({ length: 71 }, (_, index) => {
    const month = index + 13
    const theme = olderTheme(month)
    if (!theme) throw new Error(`缺少 ${month} 月龄指南`)
    const next = olderTheme(month + 1)
    const preparation = !next ? '衔接学校健康管理，按医生建议继续随访。'
      : next[0] === theme[0] ? `延伸活动 · ${theme[2]} 下次让孩子选择玩法。`
      : `下月主题 · ${next[0]}。${next[4]}`
    return stage(month, ...theme, preparation)
  }),
]

function usable(entry: Stage) {
  return entry.reviewed && entry.sources.length > 0 && entry.sources.every(key => guideSources[key]?.[1].startsWith('https://')) &&
    [entry.title, entry.signs, entry.play, entry.food, entry.issues, entry.support, entry.next].every(text => text?.trim())
}

export function validateGuides(pack: Stage[]) {
  if (pack.length !== 84 || !Array.from({ length: 84 }, (_, month) =>
    pack.filter(entry => entry.month === month && usable(entry)).length === 1).every(Boolean)) {
    throw new Error('月龄指南存在缺口、重复或缺少核对依据')
  }
}
validateGuides(stages)

const lead = (text: string) => (text.match(/^[^。！？]+[。！？]?/)?.[0] ?? text).trim()

export function summarizeStage({ month, title, signs, play, food, issues, support, next }: Pick<Stage, 'month' | 'title' | 'signs' | 'play' | 'food' | 'issues' | 'support' | 'next'>) {
  return { month, title, signs, play, food, issues, support, next,
    digest: { changes: lead(signs), play: lead(play), feeding: lead(food), issues: lead(issues) } }
}

export const monthSummaries = stages.map(summarizeStage)

export function correctedGuideAge(birth: string, reference: string, profile: CareProfile | null | undefined) {
  return profile?.premature && profile.dueDate && profile.dueDate > birth && profile.dueDate <= monthAnchor(birth, 6)
    ? calendarAge(profile.dueDate, reference) : null
}

export function guideForMonth(month: number, birth: string, today: string, profile: CareProfile | null, pack = stages) {
  const stage = pack.find(entry => entry.month === month)
  if (!stage || !usable(stage) || !calendarAge(birth, today)) return null
  const reference = calendarAge(birth, today)?.months === month ? today : monthAnchor(birth, month)
  const adjust = profile?.premature && month < 24
  const corrected = adjust ? correctedGuideAge(birth, reference, profile) : null
  const development = adjust ? pack.find(entry => entry.month === corrected?.months) : stage
  const applicable = development && usable(development) ? development : null
  return {
    ...stage, guideKey: `${guideVersion}:${month}`, version: guideVersion, corrected,
    audience: !profile && month < 24 ? '通用月龄参考 · 尚未确认早产情况'
      : adjust ? '早产儿 · 仅亲子活动按预产期参考，喂养和随访遵医嘱'
      : month >= 24 ? '按实际年龄提供家庭活动参考，特殊情况遵循随访建议' : '健康足月宝宝 · 特殊情况请咨询儿保医生',
    title: adjust ? '按随访安排支持宝宝成长' : stage.title,
    food: adjust ? '请按早产儿随访团队评估的喂养和营养方案执行。' : stage.food,
    issues: adjust ? '早产宝宝的进食、睡眠、活动和生长应结合随访团队评估。记录新的变化或不适，勿按足月儿月龄直接调整喂养、补剂或随访安排。' : stage.issues,
    next: adjust ? '准备下次随访时要讨论的进食、睡眠与互动观察。' : stage.next,
    signs: applicable?.signs ?? '尚无适用的矫正月龄，请咨询随访医生。',
    play: applicable?.play ?? '请由随访医生评估适合的互动方式。',
    stop: '宝宝转头回避、疲倦或烦躁时就停下，休息后再尝试。',
    sleep: month >= 36 ? '保持规律起床和就寝时间，睡前用共读和交谈放松。白天安排户外活动，观察白天精神状态。'
      : month >= 12 ? '保持规律的睡前流程，观察白天小睡和夜间睡眠的变化。检查睡眠区域，移走绳带和易夹住身体的物品。'
      : '婴儿入睡时仰卧，使用独立、平坦、坚实的睡面。睡眠区不放枕头、松软被褥或毛绒玩具。',
    supplements: '带上补剂包装核对 AD 和维生素 D 的实际成分，按医生制定的方案执行。空白记录不能用来判断漏服。',
    oral: month >= 36 ? '早晚用含氟牙膏刷牙，家长监督并帮助清洁，关注乳牙龋和换牙，定期做口腔检查。'
      : '第一颗乳牙萌出后，由家长用适龄软毛牙刷和米粒大小的含氟牙膏，每天早晚清洁牙齿。',
    guidanceType: month >= 24 ? 'age' : adjust ? 'premature' : profile ? 'term' : 'general',
    policy: guidancePolicy,
    references: stage.sources.map(key => ({ title: guideSources[key][0], url: guideSources[key][1] })),
    support: adjust ? '家人轮流照护，记录随访团队建议与宝宝反应。' : stage.support,
    consult: '持续进食困难、对声音反应有疑问或已会的能力消失，请尽早咨询儿科或儿保医生。',
    urgent: `若呼吸困难、口唇发青或难以唤醒，立即呼叫当地急救。${month < 3 ? '未满 3 个月体温达到 38°C，请立即就医。' : ''}`,
  }
}
