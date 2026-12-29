import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const modules = {
  react: { ...React, useLayoutEffect: React.useEffect },
  'next/link': ({ href, children }) => React.createElement('a', { href }, children),
  '@/components/RecordActionMenu': () => React.createElement('button', null, '操作菜单'),
  '@/components/TimelineEditRecordModal': () => null,
  '@/components/MemoFormModal': () => null,
  '@/components/ConfirmDialog': () => null,
  '@/components/StatsUi': { StatsPanel: ({ children }) => children, StatsEmptyState: () => null },
}

function component(name, extra = '') {
  const code = ts.transpileModule(source(`${name}.tsx`) + extra, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText
  const exports = {}
  const load = path => {
    if (path in modules) return modules[path]
    if (path.startsWith('@/lib/')) return require(`../lib/${path.slice(6)}.ts`)
    if (path.startsWith('./record-composer/')) return require(`../components/${path.slice(2)}.ts`)
    return require(path)
  }
  runInNewContext(code, { exports, require: load, URLSearchParams, fetch: (...args) => fetch(...args) })
  return exports
}

modules['@/lib/record-display'] = component('lib/record-display')
const { default: Timeline, fetchTimelineRecords } = component('components/Timeline', '\nexport { fetchTimelineRecords }')
const { default: MemoSection } = component('components/MemoSection')
const date = '2026-12-26'
const time = `${date}T12:00:00+08:00`
const feeding = { id: 'feed', babyId: 'B', recordType: 'feeding', type: 'FORMULA', startTime: time, formulaAmount: null }
const head = { id: 'head', babyId: 'B', recordType: 'health', type: 'CUSTOM', recordedAt: time, headCircumference: 42, visitKey: 'month:6' }
const render = (role, records) => renderToStaticMarkup(React.createElement(Timeline, {
  selectedBabyId: 'B', initialSelectedBabyId: 'B', initialDate: date,
  initialBabies: [{ id: 'A', role: 'OWNER', name: '甲' }, { id: 'B', role, name: '乙' }],
  initialRecords: records, initialValidDates: [date],
}))

test('只读时间轴不继承其他宝宝的可写权限；儿保测量只能转到到访更正或删除', () => {
  const viewer = render('VIEWER', [head, feeding])
  assert.match(viewer, /头围 42 cm/)
  assert.match(viewer, /日期随到访调整/)
  assert.doesNotMatch(viewer, /操作菜单|去儿保更正|删除头围/)
  const owner = render('EDITOR', [head])
  assert.match(owner, /babyId=B#checkup-month%3A6/)
  assert.match(owner, /删除头围/)
  assert.doesNotMatch(owner, /操作菜单/)
  assert.match(render('OWNER', [feeding]), /操作菜单/)
})

test('日期和宝宝不匹配的预载不会展示；缺量、仅小睡和未记录补剂有明确提示', () => {
  for (const record of [{ ...feeding, babyId: 'A' }, { ...feeding, startTime: '2026-12-25T12:00:00+08:00' }]) {
    const html = render('OWNER', [record])
    assert.match(html, /正在读取当日记录/)
    assert.doesNotMatch(html, /奶粉喂养|这一天没有记录/)
  }
  const nap = { ...head, id: 'nap', type: 'SLEEP', visitKey: null, sleepStartTime: time, sleepEndTime: `${date}T12:30:00+08:00` }
  const html = render('OWNER', [feeding, nap])
  assert.match(html, /未记录奶量/)
  assert.match(html, /未记录夜间睡眠/)
  assert.match(html, /1 次小睡 30分钟/)
  assert.match(html, /AD 未记录/)
  assert.match(html, /维D 未记录/)
  assert.doesNotMatch(html, /未补|nullml|>0<[^>]+>ml/)
  const partial = render('OWNER', [feeding, { ...feeding, id: 'measured', formulaAmount: 90 }])
  assert.match(partial, /瓶喂 2 次，仅 1 次记录奶量，合计 90 ml/)
})

test('任何一项读取失败都不返回半份记录，权限错误通知页面，跨午夜睡眠仍可展示', async context => {
  const events = []
  globalThis.window = { dispatchEvent: event => events.push(event.detail) }
  context.after(() => { delete globalThis.window })
  let health = new Response(null, { status: 503 })
  context.mock.method(globalThis, 'fetch', async url => url.startsWith('/api/health') ? health : Response.json([feeding]))
  await assert.rejects(fetchTimelineRecords('B', date))
  assert.deepEqual(events, [])
  health = new Response(null, { status: 403 })
  await assert.rejects(fetchTimelineRecords('B', date))
  assert.deepEqual(events, [{ babyId: 'B', status: 403 }])
  health = Response.json([{ ...head, babyId: 'A' }])
  await assert.rejects(fetchTimelineRecords('B', date))
  health = Response.json([{ ...head, type: 'SLEEP', recordedAt: '2026-12-25T21:00:00+08:00',
    sleepStartTime: '2026-12-25T21:00:00+08:00', sleepEndTime: `${date}T06:00:00+08:00` }])
  assert.equal((await fetchTimelineRecords('B', date)).length, 2)
})

test('未获编辑权限的备忘只展示内容和标签，不渲染任何写操作', () => {
  const memoRecords = [{ id: 'memo', title: '复诊', scheduledAt: time, completed: false }]
  const show = canEdit => renderToStaticMarkup(React.createElement(MemoSection, { babyId: 'B', memoRecords, canEdit }))
  for (const permission of [undefined, false]) {
    const html = show(permission)
    assert.match(html, /复诊/)
    assert.doesNotMatch(html, /添加备忘|操作菜单|标记为已完成/)
  }
  assert.match(show(true), /添加备忘/)
  assert.match(show(true), /操作菜单/)
})
