import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { summarizeDayMetrics } from '../lib/daily-metrics.ts'
import { dashboardDay, fetchDashboard } from '../lib/dashboard.ts'
import { readFileSync, readdirSync } from 'node:fs'

const load = createJiti(import.meta.url, {
  alias: { '@platform/ui': `${process.cwd()}/components/platform-ui.tsx` },
  jsx: { runtime: 'automatic' }, tryNative: false, fsCache: false,
})
const { DayPanel } = load('../lib/ui/DashboardDay.tsx')
const { BabyForm, JoinFamily } = load('../lib/ui/ProfileForms.tsx')
const { InvitationList, MemberRow } = load('../lib/ui/FamilyPanel.tsx')
const markup = (component, props) => renderToStaticMarkup(createElement(component, props))

test('the Web and Mini Program adapters render identical daily data and record text', () => {
  const mini = createJiti(import.meta.url, {
    alias: { '@platform/ui': `${process.cwd()}/miniprogram/src/components/platform-ui.tsx` },
    jsx: { runtime: 'automatic' }, tryNative: false, fsCache: false, moduleCache: false,
    virtualModules: {
      '@tarojs/taro': {},
      '@tarojs/components': { View: 'section', Text: 'span', Button: 'button' },
    },
  })
  const date = '2026-04-02'
  const feeding = [{ id: 'record', type: 'FORMULA', startTime: `${date}T10:24:00+08:00`, formulaAmount: 120 }]
  const initial = dashboardDay('baby', summarizeDayMetrics(feeding, [], date), feeding, [], [])
  const props = { babyId: 'baby', initial }
  const webHtml = markup(DayPanel, props)
  const miniHtml = markup(mini('../lib/ui/DashboardDay.tsx').DayPanel, props)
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
  assert.match(visible, /AD 未补/)
  assert.match(visible, /维D 已补/)
  assert.doesNotMatch(markup(DayPanel, { babyId: 'second', initial }), /专属备忘|维D 已补/)
})

test('missing sleep cycle never falls back to the midnight-clipped duration', async () => {
  const date = '2026-04-02'
  await assert.rejects(fetchDashboard(async path => path.includes('/memo?') ? [] :
    { date, feeding: [], health: [], sleepDurationMinutes: 410 }, 'baby', date), /醒来日/)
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
