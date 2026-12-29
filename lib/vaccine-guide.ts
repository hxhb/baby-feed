import { candidateProduct, quadSource, type Product } from './vaccine-rules.ts'

type GuideCode = Product | 'MenACYW' | 'Polio' | 'JE' | 'HepA'
const general = 'https://www.cdc.gov/vaccines/basics/possible-side-effects.html'
const domestic = 'https://www.yantai.gov.cn/art/2022/9/13/art_93512_3021413.html'
const injection = '打针的地方可能红、肿、疼，宝宝也可能短暂发热或比平时烦躁。'
const polio = '预防小儿麻痹症。这种病毒可能让孩子的手脚无力，严重时会导致瘫痪。'
const encephalitis = '预防蚊子传播的乙型脑炎，降低脑部感染和留下后遗症的风险。'
const liver = '预防甲型肝炎。病毒可通过受污染的食物和水传播，导致肝脏发炎。'
const meningitis = '预防相应类型的流脑细菌引起的脑膜炎和严重血液感染。'
const shot = (name: string, benefit: string, reaction = injection, source = general) => ({ name, benefit, reaction, source })

export const vaccineGuide: Record<GuideCode, ReturnType<typeof shot>> = {
  HepB: shot('乙肝疫苗', '预防乙肝病毒感染，降低以后发展成慢性肝病的风险。', '针口可能疼痛，有的孩子会发热、疲倦。'),
  BCG: shot('卡介苗', '帮助小宝宝抵御严重结核病，尤其是结核性脑膜炎。', '几周后接种处可能出现小脓疱，之后结痂、留小疤。不要挤压。如果伤口久不愈合或腋下明显肿大，请就医。', 'https://www.who.int/groups/global-advisory-committee-on-vaccine-safety/topics/bcg-vaccines'),
  Polio: shot('脊灰疫苗', polio, '注射后可能局部疼痛、发热。口服后有时会腹泻或呕吐。突然出现肢体无力要立即就医。', domestic),
  IPV: shot('脊灰疫苗（注射）', polio, '针口可能红、肿或有触痛，有时会发热。', domestic),
  bOPV: shot('脊灰疫苗（口服）', polio, '可能短暂腹泻、呕吐或发热。若突然出现手脚无力，请立即就医。', domestic),
  DTaP: shot('百白破疫苗', '预防百日咳、白喉和破伤风，减少严重咳嗽、呼吸困难和肌肉痉挛的风险。', '可能发热、哭闹、吃得少。加强针后手臂或腿部有时会肿得更明显。'),
  Penta: shot('五联疫苗', '一针预防百日咳、白喉、破伤风、小儿麻痹症和一种细菌引起的脑膜炎等严重感染。', '可能出现针口红肿、发热、嗜睡、烦躁或食欲下降。持续哭闹、难安抚时请联系医生。', 'https://www.sanofi.cn/assets/dot-cn/pages/docs/your-health/vaccine-publications/repackaging-pentaxim-20250816.pdf'),
  Quad: shot('四联疫苗', '预防百日咳、白喉、破伤风和一种会引起脑膜炎的细菌感染。四联不含小儿麻痹症疫苗。', '可能有针口疼痛、红肿或硬块，也可能发热、哭闹、食欲下降。', quadSource),
  Hib: shot('Hib 疫苗', '预防一种细菌引起的脑膜炎、肺炎等严重感染。它不能预防季节性流感。', '接种处可能发红、发热或肿胀，有时会发烧。'),
  MMR: shot('麻腮风疫苗', '同时预防麻疹、流行性腮腺炎和风疹。', '除针口不适外，有的孩子会在接种几天后发热或出现少量皮疹，也可能出现脸颊附近的腺体肿胀。'),
  JE: shot('乙脑疫苗', encephalitis, '可能发热、接种处疼痛，少数孩子出现轻微皮疹。', domestic),
  JEL: shot('乙脑疫苗（减毒）', encephalitis, '可能出现局部疼痛、短暂发热或轻微皮疹。', domestic),
  JEI: shot('乙脑疫苗（灭活）', encephalitis, '可能出现针口疼痛、红肿或发热，有时会感到疲倦。', domestic),
  MenA: shot('A 群流脑疫苗', meningitis, injection, domestic),
  MenAC: shot('A、C 群流脑疫苗', meningitis, injection, domestic),
  MenACYW: shot('四价流脑疫苗', '针对 A、C、Y、W 四种流脑细菌，帮助预防脑膜炎和严重血液感染。具体剂次要看接种证上的产品。', injection, domestic),
  HepA: shot('甲肝疫苗', liver, '可能有针口疼痛、发热、疲倦或食欲下降。', domestic),
  HepAL: shot('甲肝疫苗（减毒）', liver, '可能短暂发热，局部红肿或有触痛。', domestic),
  HepAI: shot('甲肝疫苗（灭活）', liver, '可能有针口疼痛、发热、疲倦或食欲下降。'),
  PCV13CRM: shot('13 价肺炎球菌疫苗', '预防部分肺炎球菌引起的肺炎、脑膜炎和血液感染。它不能预防所有肺炎。', '针口可能红肿或疼痛，也可能发热、犯困、吃得少或烦躁。'),
  RV5: shot('五价轮状病毒疫苗（口服）', '降低轮状病毒引起严重腹泻、呕吐和脱水的风险。', '有时会短暂腹泻、呕吐或烦躁。尤其在前两剂后的一周内，若阵发性大哭、蜷腿、反复呕吐或便血，要立即去急诊，排查肠套叠。', 'https://www.cdc.gov/rotavirus/vaccines/index.html'),
  VarV: shot('水痘疫苗', '降低患水痘和出现严重并发症的风险。', '可能针口疼痛、发热，少数孩子会出几颗像水痘的小疹子。出现疹子请联系门诊。'),
  IIV: shot('流感疫苗（灭活）', '减少患季节性流感及因流感重症住院的风险，不能预防普通感冒。', '可能针口酸痛、发热、头痛、肌肉酸痛或疲倦。'),
  EV71: shot('手足口病疫苗（EV71）', '预防一种常引起重症的病毒导致的手足口病，不能预防所有手足口病。', '可能发热、腹泻、食欲下降，针口有时会红肿、疼痛或有小硬块。', 'https://cdcp.gd.gov.cn/attachment/0/367/367404/3442953.pdf'),
}

export function guideCode(name: string): GuideCode | undefined {
  name = name.normalize('NFKC').replace(/\s/g, '')
  const exact = candidateProduct(name)
  if (exact) return exact
  if (/五联|5联/.test(name)) return 'Penta'
  if (/四联|4联/.test(name)) return 'Quad'
  if (/流脑.*(?:ACYW|ACWY)|(?:ACYW|ACWY).*流脑|四价流脑/i.test(name)) return 'MenACYW'
  if (/流脑.*A[+、]?C|A群?[+、]?C群流脑/i.test(name)) return 'MenAC'
  if (/流脑/.test(name)) return 'MenA'
  if (/13价肺炎|PCV13/i.test(name)) return 'PCV13CRM'
  if (/五价轮状|5价轮状/.test(name)) return 'RV5'
  if (/手足口|EV.?71/i.test(name)) return 'EV71'
  if (/乙脑/.test(name)) return /减毒/.test(name) ? 'JEL' : /灭活/.test(name) ? 'JEI' : 'JE'
  if (/甲肝/.test(name)) return /减毒/.test(name) ? 'HepAL' : /灭活/.test(name) ? 'HepAI' : 'HepA'
  if (/麻腮风/.test(name)) return 'MMR'
  if (/百白破/.test(name)) return 'DTaP'
  if (/乙肝/.test(name)) return 'HepB'
  if (/卡介苗/.test(name)) return 'BCG'
  if (/脊灰/.test(name)) return 'Polio'
  if (/Hib|嗜血杆菌/i.test(name)) return 'Hib'
  if (/水痘/.test(name)) return 'VarV'
  if (/灭活流感|流感灭活/.test(name)) return 'IIV'
}

export type VaccineTopic = GuideCode
