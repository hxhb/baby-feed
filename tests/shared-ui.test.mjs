import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { summarizeDayMetrics } from '../lib/daily-metrics.ts'
import { dashboardDay, fetchDashboard } from '../lib/dashboard.ts'
import { recordTypes, quickRecordGroupMeta } from '../lib/record-types.ts'
import { readFileSync, readdirSync } from 'node:fs'

const load = createJiti(import.meta.url, {
  alias: { '@platform/ui': `${process.cwd()}/components/platform-ui.tsx` },
  jsx: { runtime: 'automatic' }, tryNative: false, fsCache: false,
})
const { DayPanel } = load('../lib/ui/DashboardDay.tsx')
const { BabyHeader } = load('../lib/ui/BabyHeader.tsx')
const { BabyForm, JoinFamily } = load('../lib/ui/ProfileForms.tsx')
const { InvitationList, MemberRow } = load('../lib/ui/FamilyPanel.tsx')
const markup = (component, props) => renderToStaticMarkup(createElement(component, props))

test('dashboard keeps status in the baby card, category icons and compact record rows', () => {
  const date = '2026-04-02'
  const baby = { id: 'first', name: '宝宝', birthDate: '2026-01-01' }
  const feeding = [{ id: 'feed', type: 'FORMULA', startTime: `${date}T08:00:00+08:00`, formulaAmount: 90 }]
  const health = [{ id: 'sleep', type: 'SLEEP', recordedAt: `${date}T09:00:00+08:00`, sleepStartTime: `${date}T09:00:00+08:00` }]
  const summary = summarizeDayMetrics(feeding, health, date, { nowMs: Date.parse(`${date}T10:00:00+08:00`) })
  const html = markup(DayPanel, {
    babyId: baby.id, initial: dashboardDay(baby.id, summary, feeding, health, []),
    header: createElement(BabyHeader, { babies: [baby], current: baby, today: date }),
    onWake() {}, recordIcon: () => 'icon',
  })
  const [hero, rest] = html.split('<div class="bf-grid">')
  assert.match(hero, /dashboard-hero.*baby-avatar.*bf-sleeping.*醒了.*bf-last-milk/s)
  assert.match(rest, /bf-breast.*lucide-droplets.*bf-formula.*lucide-milk.*bf-sleep.*lucide-moon.*bf-diaper.*lucide-baby/s)
  assert.doesNotMatch(rest, /瓶喂 0次/)
  assert.match(rest, /bf-nutrition.*bf-count.*bf-record-time.*bf-record-icon/s)
})

test('the Web and Mini Program adapters render identical daily data and record text', () => {
  const mini = createJiti(import.meta.url, {
    alias: { '@platform/ui': `${process.cwd()}/miniprogram/src/components/platform-ui.tsx`, '@shared': `${process.cwd()}/lib` },
    jsx: { runtime: 'automatic' }, tryNative: false, fsCache: false, moduleCache: false,
    virtualModules: {
      '@tarojs/taro': {},
      '@tarojs/components': { View: 'section', Text: 'span', Button: 'button', Image: 'img' },
    },
  })
  const date = '2026-04-02'
  const feeding = [{ id: 'record', type: 'FORMULA', startTime: `${date}T10:24:00+08:00`, formulaAmount: 120 }]
  const initial = dashboardDay('baby', summarizeDayMetrics(feeding, [], date), feeding, [], [])
  const props = { babyId: 'baby', initial }
  const keys = ['FORMULA', 'BREAST_MILK', 'GROUP_HEALTH', 'GROUP_MEMO']
  const shortcuts = resolve => createElement(resolve('../lib/ui/QuickRecords.tsx').QuickRecordPanel, { keys, onSelect() {} })
  const webHtml = markup(DayPanel, { ...props, children: shortcuts(load) })
  const miniHtml = markup(mini('../lib/ui/DashboardDay.tsx').DayPanel, { ...props, children: shortcuts(mini) })
  for (const html of [webHtml, miniHtml]) {
    assert.match(html, /bf-nutrition.*快捷记录.*奶粉.*亲喂.*健康.*备忘.*今日记录/s)
    assert.equal((html.match(/class="bf-button bf-shortcut /g) ?? []).length, 4)
  }
  assert.match(webHtml, /<div /)
  assert.match(miniHtml, /<section /)
  assert.match(webHtml, /奶粉喂养 120ml/)
  assert.equal(miniHtml.replace(/<[^>]+>/g, ''), webHtml.replace(/<[^>]+>/g, ''))
})

test('shared dashboard renders independent supplements and isolates a previous baby during switching', () => {
  const date = '2026-04-02'
  const summary = summarizeDayMetrics([], [{ type: 'AD_VITAMIN', recordedAt: `${date}T09:00:00+08:00`, vitaminDGiven: true }], date)
  const initial = dashboardDay('first', summary, [], [], [{ id: 'memo', title: '专属备忘', scheduledAt: `${date}T12:00:00+08:00` }])
  const visible = markup(DayPanel, { babyId: 'first', initial })
  assert.match(visible, /专属备忘/)
  assert.match(visible, /AD 未记录/)
  assert.match(visible, /维D 已记录/)
  assert.doesNotMatch(markup(DayPanel, { babyId: 'second', initial }), /专属备忘|维D 已记录/)
})

test('missing bottle amounts remain unknown, even alongside measured milk', () => {
  const date = '2026-04-02'
  const feeding = [
    { id: 'milk', type: 'BREAST_MILK_BOTTLE', startTime: `${date}T10:24:00+08:00` },
    { id: 'formula', type: 'FORMULA', startTime: `${date}T11:24:00+08:00`, formulaAmount: 90 },
  ]
  const initial = dashboardDay('baby', summarizeDayMetrics(feeding, [], date), feeding, [], [])
  const html = markup(DayPanel, { babyId: 'baby', initial })
  assert.match(html, /有未记量.*90.*共 2次/s)
  assert.match(html, /母乳瓶喂 未记录奶量/)
  assert.doesNotMatch(html, /(?:undefined|null|瓶喂 1次 · 0)ml/)
})

test('only the last milk indicator looks back one Beijing day when today has solids only', async () => {
  const date = '2026-04-02'
  const feeding = [{ id: 'solid', type: 'SOLID_FOOD', startTime: `${date}T08:00:00+08:00` }]
  const summary = summarizeDayMetrics(feeding, [], date)
  const paths = []
  const initial = await fetchDashboard(async path => {
    paths.push(path)
    if (path.startsWith('/api/memo?')) return []
    if (path.startsWith('/api/feeding?')) return [
      { type: 'BREAST_MILK', startTime: '2026-04-01T23:20:00+08:00' },
      { type: 'SOLID_FOOD', startTime: '2026-04-01T23:55:00+08:00' },
    ]
    return { ...summary, feeding, health: [], sleepCycle: { cycle: summary.sleepCycle, activeOngoingSleep: null } }
  }, 'baby', date)
  assert.ok(paths.includes('/api/feeding?babyId=baby&date=2026-04-01'))
  assert.equal(initial.summary.lastMilkFeedingTime, null)
  assert.equal(initial.records.length, 1)
  assert.match(markup(DayPanel, { babyId: 'baby', initial }), /上次喂奶 昨天 23:20/)
})

test('missing sleep cycle never falls back to the midnight-clipped duration', async () => {
  const date = '2026-04-02'
  await assert.rejects(fetchDashboard(async path => path.includes('/memo?') ? [] :
    { date, feeding: [], health: [], sleepDurationMinutes: 410 }, 'baby', date), /醒来日/)
})

test('every record type has a working editor entry and a packaged Mini Program icon', () => {
  const { RecordComposer } = load('../lib/ui/RecordComposer.tsx')
  const { RecordLauncher } = load('../lib/ui/QuickRecords.tsx')
  const baby = { id: 'baby', name: '测试' }
  for (const item of recordTypes) {
    const content = markup(RecordComposer, { target: item.type, baby, breast: null, sleep: null })
    assert.ok(content.includes(`保存${item.label}记录`), item.type)
    assert.match(content, /bf-sheet-body/)
  }
  for (const item of [...recordTypes, ...quickRecordGroupMeta]) {
    const icon = readFileSync(new URL(`../miniprogram/src/assets/ui/${item.icon}-${item.tone}.png`, import.meta.url))
    assert.equal(icon.subarray(1, 4).toString(), 'PNG')
  }
  const feed = markup(RecordLauncher, { scope: 'GROUP_FEEDING' })
  const health = markup(RecordLauncher, { scope: 'GROUP_HEALTH' })
  assert.match(feed, /亲喂.*瓶喂.*奶粉.*辅食/s)
  assert.doesNotMatch(feed, /尿布|睡眠/)
  assert.match(health, /尿布.*睡眠.*维D.*备忘.*体温/s)
  assert.doesNotMatch(health, /亲喂|奶粉/)
})

test('both platforms share the same permissions, form defaults and invitation filters', () => {
  const member = { name: '家人', role: 'VIEWER', userId: 'guest', isMe: false }
  const actions = { baby: { id: 'baby', name: '宝宝' }, busy: false }
  assert.doesNotMatch(markup(MemberRow, { member, actions, canManage: false }), /移除成员|修改称谓|退出家庭/)
  assert.match(markup(MemberRow, { member, actions, canManage: true }), /移除成员/)
  const invites = [{ id: 'expired', code: 'abcdef123456', expiresAt: '2000-01-01', usedCount: 0, maxUses: 0 }]
  const html = markup(InvitationList, { invites, actions })
  assert.match(html, /aria-pressed="true"[^>]*>只读/)
  assert.doesNotMatch(html, /abcdef123456/)
  assert.match(markup(JoinFamily, { initialCode: ' ABCDEF123456 ' }), /value="abcdef123456"/)
  assert.match(markup(BabyForm, {}), /disabled=""[^>]*>保存并设为当前宝宝/)
})

test('shared components depend on platform adapters only for native controls', () => {
  const root = new URL('../lib/ui/', import.meta.url)
  for (const name of readdirSync(root).filter(name => /\.tsx?$/.test(name))) {
    const source = readFileSync(new URL(name, root), 'utf8')
    assert.doesNotMatch(source, /from ['"](?:next\/|@tarojs|react-dom|lucide-react|@prisma)|\b(?:window|document|localStorage|sessionStorage)\./, name)
  }
})
