import assert from 'node:assert/strict'
import test from 'node:test'
import { webFamily } from '../lib/web-family-client.ts'
import { createFamilyClient } from '../lib/family-client.ts'
import { currentBaby } from '../lib/family.ts'
import { getHealthFieldValidationMessage, buildHealthRecordPayload } from '../lib/health-records.ts'
import { normalizeQuickRecordKeys } from '../lib/quick-records.ts'
import { quickRecordSettings, moveKeyToIndex, toggleShortcut } from '../lib/quick-record-client.ts'
import { parseStoredActiveTimer, formatElapsed, sleepDraftMinutes, sleepEndFromDuration } from '../lib/record-timer.ts'
import { createComposerDraft } from '../lib/record-types.ts'
import { saveRecord } from '../lib/record-client.ts'

test('shortcut changes reject empty or duplicate lists before writing', async () => {
  const keys = ['DIAPER', 'FORMULA', 'SLEEP']
  assert.deepEqual(moveKeyToIndex(keys, 'SLEEP', 0), ['SLEEP', 'DIAPER', 'FORMULA'])
  assert.deepEqual(toggleShortcut(keys, 'DIAPER'), ['FORMULA', 'SLEEP'])
  assert.throws(() => toggleShortcut(['FORMULA'], 'FORMULA'), /至少保留/)
  await assert.rejects(quickRecordSettings(assert.fail, ['SLEEP', 'SLEEP']), /重复/)
  await assert.rejects(quickRecordSettings(assert.fail, []), /至少保留/)
})

test('invalid drafts and stale sleep actions never submit a write', async () => {
  const draft = createComposerDraft('baby', '2026-12-20T09:30')
  await assert.rejects(saveRecord(assert.fail, 'FORMULA', draft), /奶粉量/)
  await assert.rejects(saveRecord(assert.fail, 'AD_VITAMIN', { ...draft, adGiven: false }), /至少选择/)
  await assert.rejects(saveRecord(assert.fail, 'SLEEP', { ...draft, editingRecordId: 'sleep' }), /醒来时间/)
  assert.equal(parseStoredActiveTimer('not-json'), null)
  assert.equal(parseStoredActiveTimer(JSON.stringify({ kind: 'sleep', babyId: 'baby', startedAt: 1e30 })), null)
  assert.equal(parseStoredActiveTimer(JSON.stringify({
    kind: 'breast', babyId: 'baby', startedAt: 1000, side: 'left', leftSeconds: 1e30, rightSeconds: 0,
  })), null)
  assert.equal(formatElapsed(3661), '01:01:01')
})

test('shared sleep forms enforce the same 24-hour boundary as the server', () => {
  const draft = { ...createComposerDraft('baby', '2026-01-31T21:10'), sleepStartTime: '2026-01-31T21:10' }
  assert.equal(getHealthFieldValidationMessage('SLEEP', { ...draft, sleepEndTime: '2026-02-01T21:10' }), '')
  assert.match(getHealthFieldValidationMessage('SLEEP', { ...draft, sleepEndTime: '2026-02-01T21:11' }), /24 小时/)
})

test('manual sleep presets and custom minutes use Beijing dates across midnight and month boundaries', () => {
  const start = '2026-01-31T21:10'
  const end = sleepEndFromDuration(start, 580)
  assert.equal(end, '2026-02-01T06:50')
  assert.equal(sleepDraftMinutes(start, end), 580)
  assert.equal(sleepDraftMinutes(end, start), 0)
  assert.equal(sleepEndFromDuration(start, 0), '')
})

test('both selection policies require membership and prefer a valid active ID', () => {
  const babies = [{ id: 'one' }, { id: 'two' }]
  for (const fallback of ['first', 'only']) {
    assert.equal(currentBaby(babies, 'two', fallback), babies[1])
    assert.equal(currentBaby([], 'two', fallback), undefined)
  }
  assert.equal(currentBaby(babies, 'removed', 'first'), babies[0])
  assert.equal(currentBaby(babies, 'removed'), undefined)
})

test('web and injected clients send the same family requests with platform-specific authentication', async context => {
  const browser = []
  const injected = []
  const result = { babyId: 'baby', name: '宝宝', alreadyMember: false, role: 'VIEWER' }
  context.mock.method(globalThis, 'fetch', async (path, options) => {
    assert.equal(options.headers?.Authorization, undefined)
    browser.push([path, options.method, JSON.parse(options.body)])
    return Response.json(result)
  })
  const client = createFamilyClient(async (path, options) => {
    injected.push([path, options.method, options.data])
    return result
  })
  for (const api of [webFamily, client]) {
    assert.deepEqual(await api.acceptInvite(' ABCDEF123456 '), result)
    await api.editMember('baby', 'member', { role: 'VIEWER' })
    await api.updateProfile({ name: '家人' })
  }
  assert.deepEqual(browser, injected)
  assert.deepEqual(browser[0], ['/api/baby-invites/accept', 'POST', { code: 'abcdef123456' }])
})

test('family responses for a different baby are rejected and failed profile reads cannot populate a household', async () => {
  const client = createFamilyClient(async path => {
    if (path === '/api/user/profile') throw new Error('offline')
    if (path === '/api/babies') return [{ id: 'first', name: '宝宝' }]
    return { babyId: 'other', members: [], invites: [] }
  })
  await assert.rejects(client.loadFamily('first'), /家庭成员/)
  await assert.rejects(client.loadHousehold(), /offline/)
  assert.equal((await client.loadBabyChoices()).defaultId, 'first')
})

test('record preferences, validation and payloads run without a UI framework', () => {
  assert.deepEqual(normalizeQuickRecordKeys(['FORMULA', 'SLEEP', 'SLEEP', 'bad']), ['FORMULA', 'SLEEP'])
  const sleep = { sleepStartTime: '2026-12-20T22:15', sleepEndTime: '2026-12-21T06:20', sleepQuality: '' }
  assert.equal(getHealthFieldValidationMessage('SLEEP', sleep), '')
  assert.equal(buildHealthRecordPayload('SLEEP', sleep).sleepEndTime, '2026-12-21T06:20:00+08:00')
  assert.match(getHealthFieldValidationMessage('SLEEP', { ...sleep, sleepEndTime: sleep.sleepStartTime }), /晚于/)
  assert.equal(getHealthFieldValidationMessage('AD_VITAMIN', { vitaminDGiven: true, adGiven: false }), '')
  assert.match(getHealthFieldValidationMessage('VACCINE', {
    vaccineName: '测试', vaccineDoseNumber: '3', vaccineTotalDoses: '2',
  }), /不能大于/)
})
