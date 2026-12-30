import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createJiti } from 'jiti'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { vaccineAgenda } from '../lib/vaccine-agenda.ts'
import { vaccineGuide, guideCode } from '../lib/vaccine-guide.ts'
import { productCodes } from '../lib/vaccine-rules.ts'
import { loadPlan } from '../lib/growth-service.ts'

const memo = (id, title, scheduledAt, completed = false) => ({ id, title, scheduledAt, completed })

test('月龄详情收起发育记录，区分未来、未读取和只读状态', () => {
  const load = createJiti(import.meta.url, {
    alias: { '@': process.cwd() }, jsx: { runtime: 'automatic' }, tryNative: false, fsCache: false,
  })
  const Detail = load('../app/growth/MonthGuideDetail.tsx').default
  const render = (overrides, edit = true) => renderToStaticMarkup(createElement(Detail, {
    node: { month: 6, observationsKnown: true, milestones: [], vaccines: [], records: [], memos: [], checkups: [], ...overrides },
    currentMonth: 6, today: '2026-12-30', edit, states: [], data: { guide: { signs: '本月参考', references: [] } },
  }))
  const empty = render({})
  assert.match(empty, /宝贝变化.*记录变化.*本月参考/s)
  assert.doesNotMatch(empty, /发育瞬间|暂无本月实际观察/)
  const future = render({ month: 7 })
  assert.match(future, /本月参考/)
  assert.doesNotMatch(future, /记录变化|全部观察|发育瞬间/)
  const unavailable = render({ observationsKnown: false })
  assert.match(unavailable, /发育记录暂未读取/)
  assert.doesNotMatch(unavailable, /记录变化|全部观察/)
  const history = render({ month: 5, milestones: [{ id: 'one', title: '翻身', date: '2026-11-30', description: '自主翻身' }] }, false)
  assert.match(history, /全部观察.*<details[^>]*><summary[^>]*>.*发育瞬间 · 1 条.*<\/summary>.*自主翻身/s)
  assert.doesNotMatch(history, /记录变化|<details[^>]* open/)
})

test('未关联的家庭安排按北京日期显示，同一待办只出现一次且不改变处理状态', () => {
  const input = [
    memo('later', '接种五联 第4剂', '2027-07-08T00:00:00Z'),
    memo('early', '接种13价肺炎球菌结合疫苗 第4剂', '2027-01-01T16:30:00Z'),
    memo('other', '买纸尿裤', '2027-01-01'),
    memo('check', '咨询五联疫苗', '2027-07-02'),
    memo('done', '乙肝（第三针） + 流脑A群疫苗', '2026-07-04', true),
    memo('first', '接种五联疫苗(百白破-脊灰-Hib) 第2/2剂', '2027-07-01'),
  ]
  const before = structuredClone(input)
  const agenda = vaccineAgenda(input, [{ id: 'later', itemKey: 'DTaP:4' }, { id: 'later', itemKey: 'Polio:4' }])
  assert.deepEqual(agenda.map(row => row.id), ['done', 'early', 'first', 'check', 'later'])
  assert.deepEqual(agenda[0].topics, ['HepB', 'MenA'])
  assert.equal(agenda[1].date, '2027-01-02')
  assert.deepEqual(agenda.filter(row => row.conflict).map(row => row.id), ['first', 'later'])
  assert.deepEqual(agenda.at(-1).keys, ['DTaP:4', 'Polio:4'])
  assert.deepEqual(input, before)
})

test('儿保和养育备忘只在正文提到接种证时不进入疫苗待办，明确关联与真实预约仍保留', () => {
  const input = [
    { ...memo('home', '新生儿家庭访视', '2027-01-02'), content: '核对新生儿筛查与接种。' },
    { ...memo('care', '6 月龄儿保随访', '2027-01-03'), content: '带好接种证，核对乙肝。' },
    { ...memo('review', '儿保随访 · 核对接种史', '2027-01-03'), content: '回顾既往接种情况。' },
    { ...memo('guide', '6 月龄 · 喂养与补剂', '2027-01-04'), content: '问问儿保时的接种安排。' },
    { ...memo('linked', '家庭安排', '2027-01-05'), content: '核实针次' },
    { ...memo('vaccine', '接种五联 第1剂', '2027-01-06'), content: '确认产品' },
    { ...memo('legacy', '去社区', '2027-01-07'), content: '预约接种百白破疫苗' },
    { ...memo('book', '带接种证', '2027-01-08'), content: '先回顾资料' },
  ]
  assert.deepEqual(vaccineAgenda(input, [{ id: 'linked', itemKey: 'DTaP:1' }]).map(row => row.id), ['linked', 'vaccine', 'legacy'])
})

test('每种可录入产品都提供预防作用、反应及出处，名称匹配只用于阅读', () => {
  for (const code of productCodes) {
    const guide = vaccineGuide[code]
    assert.ok(guide.name && guide.benefit && guide.reaction && guide.source.startsWith('https://'))
  }
  assert.equal(guideCode('流脑ACYW135'), 'MenACYW')
  assert.equal(guideCode('乙脑(减毒)'), 'JEL')
  assert.equal(guideCode('5价轮状病毒疫苗'), 'RV5')
  assert.equal(guideCode('手足口病疫苗'), 'EV71')
  assert.equal(guideCode('未知疫苗'), undefined)
})

test('已有地区偏好不再改变国家程序和自选项目', async () => {
  const read = vaccineRegion => loadPlan({ baby: { findUniqueOrThrow: async () => ({
    birthDate: '2026-01-01', vaccineRegion, healthRecords: [], growthLinks: [], vaccineOverrides: [], vaccineChoices: [],
  }) } }, 'baby', new Date('2026-12-22'))
  assert.deepEqual(await read('历史地区'), await read(null))
})

test('成长入口为单一月龄时间轴，详情抽屉复用既有接口和弹窗', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const page = read('app/growth/page.tsx')
  const content = read('app/growth/GrowthPageContent.tsx')
  const calendar = read('app/growth/GrowthCalendar.tsx')
  const drawer = read('app/growth/GrowthDrawers.tsx')
  const card = read('app/growth/TimelineMonthCard.tsx')
  const summary = read('components/GrowthSummary.tsx')
  assert.match(content, /normalizeGrowthQuery/)
  assert.match(page, /GROWTH_ENTRY_ENABLED/)
  assert.match(calendar, /visibleTimelineMonths/)
  assert.match(calendar, /resolveGrowthHash/)
  assert.match(calendar, /history\.replaceState/)
  assert.doesNotMatch(calendar, /成长分类|疫苗分类|发育回顾|仅看疫苗|仅看儿保|0–1岁/)
  assert.match(calendar, /回本月/)
  assert.match(calendar, /pb-24/)
  assert.match(calendar, /返回统计导航与成长档案/)
  assert.match(calendar, /GrowthStatsToolbar/)
  assert.match(drawer, /<AdaptiveDialog/)
  for (const label of ['宝贝变化', '早教互动', '喂养调整', '常见问题与注意', '疫苗与儿保']) assert.ok(card.includes(label))
  assert.match(card, /kind: 'month'/)
  assert.match(drawer, /MonthGuideDetail/)
  assert.match(drawer, /returnScroll/)
  assert.match(drawer, /body\.scrollTop = returnScroll\.current/)
  assert.match(read('app/growth/MonthGuideDetail.tsx'), /本月疫苗与儿保/)
  assert.match(summary, /本月成长焦点/)
  assert.match(summary, /href=\{growthHref\(babyId\)\}/)
  assert.doesNotMatch(read('app/growth/Development.tsx'), /window\.confirm/)
})

test('成长并入统计四同级入口，原五项底栏与统计接种进度保持独立', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const navbar = read('components/Navbar.tsx')
  const statsPage = read('app/stats/page.tsx')
  const stats = read('components/Stats.tsx')
  const navigation = read('components/StatsNavigation.tsx')
  assert.equal((navbar.match(/href: '\/[^']*', label:/g) ?? []).length, 5)
  assert.doesNotMatch(navbar, /href: '\/growth'/)
  assert.match(navbar, /item\.href === '\/stats' && \(pathname === '\/growth'/)
  assert.match(statsPage, /normalizeStatsTab\(query\.tab, process\.env\.GROWTH_ENTRY_ENABLED !== 'false'\)/)
  assert.ok(statsPage.indexOf('return <GrowthPageContent') < statsPage.indexOf('await getPreloadedStatsPageData(query.babyId)'))
  assert.match(stats, /<StatsToolbar/)
  assert.match(stats, /router\.push\(statsHref\('growth', selectedBabyId\)\)/)
  assert.match(stats, /buildVaccineProgressGroups/)
  assert.doesNotMatch(stats, /<GrowthSummary/)
  assert.match(navigation, /growthVisible \? '趋势' : '趋势与疫苗'/)
  assert.match(navigation, /key: 'growth', label: '成长'/)
  assert.match(read('app/growth/GrowthStatsToolbar.tsx'), /<StatsToolbar value="growth"/)
})

test('成长与趋势共享同一个统计工具栏，同一入口名称、原生宝宝选择与单行吸顶保持', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const calendar = read('app/growth/GrowthCalendar.tsx')
  const toolbar = read('app/growth/GrowthStatsToolbar.tsx')
  const navigation = read('components/StatsNavigation.tsx')
  const drawer = read('app/growth/GrowthDrawers.tsx')
  assert.doesNotMatch(navigation, /if \(value === 'growth'\)/)
  assert.match(navigation, /<StatsPanel padding="toolbar"/)
  assert.match(navigation, /return <StatsSegmentedTabs/)
  assert.doesNotMatch(toolbar, /StatsPanel|sticky/)
  assert.match(calendar, /aria-label="切换宝宝"/)
  assert.match(calendar, /min-w-0 truncate/)
  assert.match(calendar, /<ChevronDown/)
  assert.match(calendar, /aria-label="成长档案" title="成长档案"/)
  assert.match(calendar, /aria-label="成长提醒设置"/)
  assert.match(calendar, /矫正月龄待核对/)
  assert.match(drawer, /title = '成长档案'/)
  assert.equal((calendar.match(/sticky top-/g) ?? []).length, 1)
})

test('明确的月龄跳转与被动阅读分离，失败数据可重试并保留真实记录', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const calendar = read('app/growth/GrowthCalendar.tsx')
  const scroll = read('app/growth/useMonthScroll.ts')
  const client = read('lib/growth-client.ts')
  const summary = read('components/GrowthSummary.tsx')
  assert.match(calendar, /visibleTimelineMonths\(nodes, current, anchorMonth\)/)
  assert.match(calendar, /const selected = active \?\? anchorMonth \?\? current/)
  assert.match(calendar, /if \(!dataReady\) return/)
  assert.match(scroll, /applied\.current === request\.serial/)
  assert.match(scroll, /visibleGrowthMonth/)
  assert.match(scroll, /paused/)
  assert.doesNotMatch(calendar, /history\.pushState/)
  assert.match(calendar, /patchMembership\(growthAlertPatch\(body\)\)/)
  assert.ok(calendar.indexOf('patchMembership(growthAlertPatch(body))') < calendar.indexOf("window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))"))
  assert.match(summary, /epoch\.current === requestEpoch/)
  assert.match(summary, /guidanceSummaryForMonth/)
  assert.match(client, /data: previous\?\.url === url \? previous.data : null/)
  assert.match(read('app/growth/GrowthDrawers.tsx'), /AttentionDetails/)
  const stats = read('app/stats/page.tsx')
  assert.ok(stats.indexOf('if (invalidBabySelection)') < stats.indexOf('<StatsPageClient'))
})

test('月龄指南待办为标题同排无填充图标，编辑权限与预填记录保持，儿保准备对只读成员可见', () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const detail = read('app/growth/MonthGuideDetail.tsx')
  const care = read('app/growth/CarePanels.tsx')
  const preparation = read('app/growth/CheckupPreparation.tsx')
  assert.match(detail, /aria-label=\{memo.label\} title=\{memo.label\}/)
  assert.match(detail, /size-11 shrink-0/)
  assert.match(detail, /<ListPlus/)
  assert.equal((detail.match(/memo=\{edit \?/g) ?? []).length, 3)
  assert.doesNotMatch(detail, />\+ 待办</)
  assert.match(detail, /compose\('MEMO', \{ babyId, memoTitle:/)
  assert.match(detail, /guide && !deferred/)
  assert.match(detail, /node\.checkups\.map\(visit => <CheckupPreparation/)
  assert.match(detail, /node\.bloodReminder && <SharedBloodPreparation/)
  assert.match(care, /<CheckupPreparation node=\{node\}/)
  assert.ok(care.indexOf('<CheckupPreparation node={node}') < care.indexOf('<Fact title="本次到访"'))
  assert.match(preparation, /这次关注什么/)
  assert.match(preparation, /可以问医生/)
  assert.doesNotMatch(preparation, /edit:|onClick|save\(/)
  assert.match(preparation, /早产宝宝/)
})
