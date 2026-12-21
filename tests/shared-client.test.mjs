import assert from 'node:assert/strict'
import test from 'node:test'
import { webFamily } from '../lib/web-family-client.ts'
import { createFamilyClient } from '../lib/family-client.ts'
import { currentBaby } from '../lib/family.ts'
import { getHealthFieldValidationMessage, buildHealthRecordPayload } from '../lib/health-records.ts'
import { normalizeQuickRecordKeys } from '../lib/quick-records.ts'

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
