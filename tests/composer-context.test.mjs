import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { babyNavigationHref } from '../lib/stats-navigation.ts'
import { createJiti } from 'jiti'
import { canUndoCreation, saveRecord, undoRecord } from '../lib/record-client.ts'
import { createComposerDraft } from '../lib/record-types.ts'
import { cancelSleep, wakeDraft, wakePatch } from '../lib/record-timer.ts'
import {
  canWrite,
  clearSavedTimer,
  draftKey,
  editDraft,
  mergeDraft,
  notifyAccessFailure,
  recordRequest,
  resolveTarget,
  syncSleepTimer,
  withoutBaby,
} from '../components/record-composer/composer-context.ts'

test('显式对象优先于当前页面；只有无页面上下文时才使用账号默认值', () => {
  assert.equal(resolveTarget(undefined, 'B', 'A'), 'B')
  assert.equal(resolveTarget('C', 'B', 'A'), 'C')
  assert.equal(resolveTarget(undefined, undefined, 'A'), 'A')
  assert.equal(resolveTarget(undefined, '', 'A'), '')
  assert.equal(resolveTarget('', 'B', 'A'), '')
})

test('只允许 OWNER 和 EDITOR 记录，缺失或只读对象不回退到可写宝宝', () => {
  const babies = [{ id: 'A', role: 'OWNER' }, { id: 'B', role: 'VIEWER' }]
  for (const page of ['B', 'revoked', '']) {
    const target = resolveTarget(undefined, page, 'A')
    assert.equal(canWrite(babies.find(baby => baby.id === target)), false)
  }
  assert.equal(canWrite(babies[0]), true)
  assert.equal(canWrite({ role: 'EDITOR' }), true)
  assert.equal(canWrite({ id: 'C' }), false)
})

test('草稿按账号、宝宝和类型隔离，更新不能改绑，撤权只删除相关草稿', () => {
  const key = draftKey('parent', 'A', 'WEIGHT')
  const otherBaby = draftKey('parent', 'B', 'WEIGHT')
  const otherType = draftKey('parent', 'A', 'SLEEP')
  const otherUser = draftKey('guest', 'A', 'WEIGHT')
  assert.equal(new Set([key, otherBaby, otherType, otherUser]).size, 4)
  const original = { babyId: 'A', notes: 'A 的备注', dirty: true }
  const edited = mergeDraft(original, { babyId: 'B', weight: '7' }, false)
  assert.deepEqual(edited, { ...original, weight: '7' })
  const drafts = { [key]: edited, [otherBaby]: { babyId: 'B', notes: 'B 的备注' }, [otherType]: original }
  assert.deepEqual(withoutBaby(drafts, 'A'), { [otherBaby]: drafts[otherBaby] })
})

test('同步 B 的睡眠不能覆盖或清除 A 的计时', () => {
  const sleep = { kind: 'sleep', babyId: 'A', startedAt: 1000, recordId: 'sleep-A' }
  const breast = { kind: 'breast', babyId: 'A', startedAt: 1000 }
  const ongoing = { startTime: '2026-12-26T09:00:00Z', id: 'sleep-B' }
  for (const timer of [sleep, breast]) {
    assert.equal(syncSleepTimer(timer, 'B', ongoing), timer)
    assert.equal(syncSleepTimer(timer, 'B', null), timer)
  }
  assert.equal(syncSleepTimer(sleep, 'A', null), null)
  assert.equal(syncSleepTimer(null, 'B', ongoing).babyId, 'B')
})

test('修改预填字段保留宝宝、睡眠原记录和其余字段，撤权后不重建草稿', () => {
  const key = draftKey('parent', 'A', 'SLEEP')
  const original = { babyId: 'A', editingRecordId: 'sleep-A', sleepStartTime: '2026-12-26T01:00', dirty: false }
  let drafts = editDraft({ [key]: original }, key, { sleepEndTime: '2026-12-26T07:00' }, true)
  drafts = editDraft(drafts, key, { babyId: 'B', editingRecordId: null, notes: '醒来' }, true)
  assert.deepEqual(drafts[key], { ...original, dirty: true, sleepEndTime: '2026-12-26T07:00', notes: '醒来' })
  assert.deepEqual(editDraft({}, key, { notes: '已撤权' }, true), {})
})

test('只允许撤销明确新建且有 ID 的记录，不删除自动合并的原睡眠', () => {
  assert.equal(canUndoCreation('health', 200, 'old'), false)
  assert.equal(canUndoCreation('health', 201, 'new'), true)
  assert.equal(canUndoCreation('feeding', 201, ''), false)
  assert.equal(canUndoCreation('milestones', 200, 'new'), true)
})

test('发育观察按北京时间日期创建，撤销时只删除本次创建的记录', async () => {
  const writes = []
  const request = async (path, { method, data, onSuccessStatus }) => {
    writes.push([path, method, data])
    onSuccessStatus?.(200)
    return { id: 'new' }
  }
  const draft = createComposerDraft('A', '2026-01-01T00:05')
  await assert.rejects(saveRecord(assert.fail, 'MILESTONE', draft), /请选择/)
  const saved = await saveRecord(request, 'MILESTONE', { ...draft, skill: 'roll', notes: ' 翻身 ' })
  await undoRecord(request, saved)
  assert.deepEqual(writes, [
    ['/api/milestones?babyId=A', 'PUT', { action: 'save', skill: 'roll', date: '2026-01-01', description: '翻身' }],
    ['/api/milestones?babyId=A', 'PUT', { action: 'remove', id: 'new' }],
  ])
})

test('结束睡眠保留秒和版本；同一分钟内更改入睡时间也拒绝结束和取消', async context => {
  context.mock.method(Date, 'now', () => Date.parse('2026-01-02T07:00:00+08:00'))
  const start = '2026-01-01T14:00:23.456Z'
  const draft = wakeDraft('A', start, 'sleep', '2026-01-02T06:35')
  const restored = mergeDraft({ ...draft, notes: '夜醒', sleepQuality: '一般' }, wakePatch('A', start, 'sleep'), false)
  assert.equal(restored.notes, '夜醒')
  assert.equal(restored.sleepQuality, '一般')
  const row = { id: 'sleep', sleepStartTime: start, sleepEndTime: null }
  const writes = []
  const request = async (path, options) => {
    if (!options) return [row]
    writes.push([path, options])
    return row
  }
  const version = '2026-01-01T14:02:00.000Z'
  const saved = await saveRecord(request, 'SLEEP', draft, version)
  assert.equal(saved.undo, null)
  assert.match(writes[0][0], /expectOpen=true/)
  assert.equal(writes[0][1].data.sleepStartTime, start)
  assert.equal(writes[0][1].data.expectedUpdatedAt, version)
  await cancelSleep(request, 'A', 'sleep', start)
  assert.match(writes[1][0], /expectedOngoingStart=2026-01-01T14%3A00%3A23.456Z/)
  row.sleepStartTime = '2026-01-01T14:00:55.000Z'
  await assert.rejects(saveRecord(request, 'SLEEP', draft, version), /已变更/)
  await assert.rejects(cancelSleep(request, 'A', 'sleep', start), /已变更/)
  assert.equal(writes.length, 2)
})

test('条件写入的记录冲突不撤销宝宝权限；已切换对象不会再发起写入', async context => {
  const denied = []
  let active = true
  const request = recordRequest('A', babyId => denied.push(babyId), () => active)
  const fetch = context.mock.method(globalThis, 'fetch', async () => Response.json({ error: '已删除' }, { status: 404 }))
  await assert.rejects(request('/api/health/id?babyId=A&expectOpen=true', { method: 'DELETE' }), /已变更/)
  assert.deepEqual(denied, [])
  await assert.rejects(request('/api/memo', { method: 'POST' }), /已删除/)
  assert.deepEqual(denied, ['A'])
  active = false
  await assert.rejects(request('/api/memo', { method: 'POST' }), /记录对象已变更/)
  assert.equal(fetch.mock.callCount(), 2)
})

test('保存只结束对应计时，保留已替换的睡眠或亲喂计时', () => {
  const breast = { kind: 'breast', babyId: 'A', startedAt: 1000 }
  const sleep = { kind: 'sleep', babyId: 'A', startedAt: 1000, recordId: 'sleep-A' }
  assert.equal(clearSavedTimer(breast, breast, 'A', 'milk'), null)
  assert.equal(clearSavedTimer(breast, { ...breast }, 'A', 'milk'), breast)
  assert.equal(clearSavedTimer(sleep, null, 'A', 'sleep-A'), null)
  assert.equal(clearSavedTimer(sleep, null, 'B', 'sleep-A'), sleep)
  assert.equal(clearSavedTimer(sleep, null, 'A', 'old'), sleep)
})

test('读取失败携带状态码，写入 403 仅撤销编辑权限，临时错误不清理', () => {
  const events = []
  const denied = []
  globalThis.window = { dispatchEvent: event => events.push([event.type, event.detail]) }
  try {
    for (const status of [401, 403, 404]) {
      assert.equal(notifyAccessFailure({ status }, 'B'), true)
      assert.deepEqual(events.pop(), ['baby-feed:access-revoked', { babyId: 'B', status }])
    }
    assert.equal(notifyAccessFailure({ status: 403 }, 'B', babyId => denied.push(babyId)), true)
    assert.equal(notifyAccessFailure({ status: 404 }, 'A', babyId => denied.push(babyId)), true)
    assert.deepEqual(denied, ['B', 'A'])
    for (const status of [200, 429, 500]) assert.equal(notifyAccessFailure({ status }, 'B'), false)
    assert.deepEqual(events, [])
  } finally {
    delete globalThis.window
  }
})

function loadComponent(name, imports = {}) {
  const require = createRequire(import.meta.url)
  const source = readFileSync(new URL(`../components/${name}.tsx`, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  const load = path => imports[path] ?? (path === 'react' ? { ...React, useLayoutEffect: React.useEffect } : require(path))
  runInNewContext(outputText, { require: load, exports })
  return exports
}

test('亲喂完成可在保留后台计时的同时核对时长并保存', () => {
  const load = createJiti(import.meta.url, {
    alias: { '@platform/ui': `${process.cwd()}/components/platform-ui.tsx`, '@': process.cwd() },
    jsx: { runtime: 'automatic' }, tryNative: false, fsCache: false,
    virtualModules: { react: { ...React, useLayoutEffect: React.useEffect } },
  })
  const { default: Editor } = load('../components/record-composer/RecordComposerEditor.tsx')
  const render = reviewingTimer => renderToStaticMarkup(React.createElement(Editor, {
    type: 'BREAST_MILK', babies: [{ id: 'A', role: 'OWNER' }],
    draft: { ...createComposerDraft('A', ''), leftBreastDuration: '1' },
    timer: { kind: 'breast', babyId: 'A', side: 'left', startedAt: 1000, leftSeconds: 0, rightSeconds: 0 },
    timerNow: 61000, reviewingTimer,
  }))
  assert.match(render(false), /正在计时/)
  assert.doesNotMatch(render(false), /保存亲喂记录/)
  assert.match(render(true), /左侧 · 分钟.*保存亲喂记录/)
  assert.doesNotMatch(render(true), /正在计时|实时计时/)
})

test('在 A 页刷新成员列表时清理 B；后退到 B 的预载页面不会恢复旧资料', () => {
  const context = loadComponent('PageBabyContext')
  const { default: Boundary } = loadComponent('BabyAccessBoundary', { './PageBabyContext': context })
  const owner = { id: 'A', role: 'OWNER' }
  const viewer = { id: 'B', role: 'VIEWER' }
  const initial = { members: null, revoked: new Set(), sessionExpired: false }
  const before = { ...initial, members: [owner, viewer] }
  const lost = context.missingMembers(before, [owner], 'A')
  assert.deepEqual(Array.from(lost), ['B'])
  const after = { ...before, members: [owner], revoked: new Set(lost) }
  const render = (snapshot, babyId) => renderToStaticMarkup(React.createElement(context.PageBabyContext.Provider,
    { value: { snapshot, register: () => {}, babyId } },
    React.createElement(Boundary, { babyId }, '预载资料')))
  assert.match(render(initial, 'B'), /预载资料/)
  assert.match(render(before, 'B'), /预载资料/)
  assert.match(render(after, 'A'), /预载资料/)
  for (const snapshot of [after, { ...after, members: null }, { ...before, revoked: after.revoked }, { ...initial, members: [owner] }]) {
    const html = render(snapshot, 'B')
    assert.match(html, /当前无法访问这个宝宝/)
    assert.doesNotMatch(html, /预载资料/)
  }
  assert.match(render({ ...initial, sessionExpired: true }, 'A'), /登录已过期/)
  assert.deepEqual(Array.from(context.missingMembers(before, [owner, viewer], 'A')), [])
})

test('首页、品牌入口、统计和时间轴保留当前宝宝，设置和记录入口不加参数', () => {
  for (const path of ['/', '/stats', '/timeline']) {
    assert.equal(babyNavigationHref(path, 'B&家'), `${path}?babyId=B%26%E5%AE%B6`)
    assert.equal(babyNavigationHref(path, ''), path)
  }
  for (const path of ['/settings', '/add']) assert.equal(babyNavigationHref(path, 'B'), path)
  const navbar = readFileSync(new URL('../components/Navbar.tsx', import.meta.url), 'utf8')
  assert.match(navbar, /babyNavigationHref\('\/', babyId\)/)
  assert.equal(navbar.match(/href=\{babyNavigationHref\(item.href, babyId\)\}/g)?.length, 2)
  assert.match(navbar, /router\.prefetch\(babyNavigationHref\(href, babyId\)\)/)
  assert.match(navbar, /pathname === item\.href/)
})
