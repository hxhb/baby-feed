import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { createJiti } from 'jiti'
import { NextRequest } from 'next/server.js'
import { encode } from 'next-auth/jwt'
import bcrypt from 'bcryptjs'

const directory = await mkdtemp(join(tmpdir(), 'baby-feed-family-'))
process.env.DATABASE_URL = `file:${join(directory, 'test.db')}`
process.env.NEXTAUTH_SECRET = randomBytes(32).toString('hex')
process.env.NEXTAUTH_URL = 'http://localhost:3000'
process.env.TRUST_PROXY = 'true'
process.env.WECHAT_MINI_APP_ID = 'test-app'
process.env.WECHAT_MINI_APP_SECRET = 'test-only'
process.env.WECHAT_CONTENT_SECURITY = 'false'
execFileSync(process.execPath, ['scripts/migrate.mjs'])

const load = createJiti(import.meta.url, {
  alias: { '@': process.cwd() }, tryNative: false,
  virtualModules: { 'next/cache': { revalidatePath() {} } },
})
const { prisma } = load('../lib/prisma.ts')
const { issueTokens, rotateRefreshToken, signAccessToken, signBindTicket } = load('../lib/miniprogram-token.ts')
const profile = load('../app/api/user/profile/route.ts')
const owner = await prisma.user.create({ data: { name: 'Owner' } })
const member = await prisma.user.create({ data: { name: 'Member' } })

after(async () => {
  await prisma.$disconnect()
  await rm(directory, { recursive: true, force: true })
})

function request(method, body, user = owner, headers = {}) {
  return new NextRequest('http://localhost:3000/api/test', {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Real-IP': '127.0.0.1',
      ...(user && { Authorization: `Bearer ${signAccessToken(user.id, user.passwordVersion)}` }),
      ...headers,
    },
    body: JSON.stringify(body),
  })
}

async function createBaby(role = 'EDITOR') {
  return prisma.baby.create({
    data: {
      name: 'Baby', birthDate: new Date(), gender: 'MALE', createdBy: owner.id,
      members: { create: [{ userId: owner.id, role: 'OWNER' }, { userId: member.id, role }] },
    },
  })
}

test('an explicit bearer selects only its own principal even with a valid cookie', async () => {
  const cookie = await encode({ secret: process.env.NEXTAUTH_SECRET, token: { id: owner.id, passwordVersion: 0 } })
  const headers = { cookie: `next-auth.session-token=${cookie}` }
  const result = await profile.GET(request('GET', undefined, member, headers))
  assert.equal((await result.json()).id, member.id)
  const invalid = await profile.GET(request('GET', undefined, null, { ...headers, Authorization: 'Bearer expired' }))
  assert.equal(invalid.status, 401)
  assert.equal((await profile.GET(request('GET', undefined, null, headers))).status, 200)
})

test('profile rejects an empty selection and a baby outside the family, accepts null', async () => {
  assert.equal((await profile.PUT(request('PUT', { activeBabyId: '' }))).status, 400)
  assert.equal((await profile.PUT(request('PUT', { activeBabyId: member.id }))).status, 404)
  assert.equal((await profile.PUT(request('PUT', { activeBabyId: null }))).status, 200)
})

test('refresh rotation rolls back when issuance fails and has only one concurrent winner', async () => {
  const { refreshToken } = await issueTokens(owner.id, 0)
  const secret = process.env.NEXTAUTH_SECRET
  delete process.env.NEXTAUTH_SECRET
  try {
    await assert.rejects(rotateRefreshToken(refreshToken), /NEXTAUTH_SECRET/)
  } finally {
    process.env.NEXTAUTH_SECRET = secret
  }
  const attempts = await Promise.all([rotateRefreshToken(refreshToken), rotateRefreshToken(refreshToken)])
  assert.equal(attempts.filter(Boolean).length, 1)
  assert.equal(await prisma.refreshToken.count({ where: { userId: owner.id, revokedAt: null } }), 1)
})

test('invalid invitations never silently create a disconnected WeChat account', async () => {
  const register = load('../app/api/auth/wechat/register/route.ts')
  const bindTicket = signBindTicket({ appId: 'test-app', openId: 'new-open-id' })
  const result = await register.POST(request('POST', { bindTicket, inviteCode: 'abcdef123456' }, null))
  assert.equal(result.status, 409)
  assert.equal(await prisma.authIdentity.count({ where: { openId: 'new-open-id' } }), 0)
})

test('invalid role cannot produce an editor invite and concurrent joins respect the limit', async () => {
  const baby = await createBaby()
  const invites = load('../app/api/babies/[id]/invites/route.ts')
  const accept = load('../app/api/baby-invites/accept/route.ts')
  const result = await invites.POST(request('POST', { role: 'viewer' }), { params: { id: baby.id } })
  assert.equal(result.status, 400)
  const invite = await prisma.babyInvite.create({
    data: { babyId: baby.id, createdBy: owner.id, role: 'VIEWER', code: '123456789abc', maxUses: 1 },
  })
  const guests = await Promise.all(['First', 'Second'].map(name => prisma.user.create({ data: { name } })))
  const responses = await Promise.all(guests.map(user => accept.POST(request('POST', { code: invite.code }, user))))
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409])
  assert.equal(await prisma.babyMember.count({ where: { babyId: baby.id, role: 'VIEWER' } }), 1)
  const joined = guests[responses.findIndex(response => response.status === 200)]
  const repeated = await accept.POST(request('POST', { code: invite.code }, joined))
  assert.equal((await repeated.json()).alreadyMember, true)
  assert.equal((await prisma.babyInvite.findUnique({ where: { id: invite.id } })).usedCount, 1)
})

test('removing a member revokes their invites, reminder visibility and pending webhook deliveries', async context => {
  const baby = await createBaby('OWNER')
  const invite = await prisma.babyInvite.create({
    data: { babyId: baby.id, createdBy: member.id, role: 'EDITOR', code: 'abcdef654321' },
  })
  const rule = await prisma.reminderRule.create({
    data: { userId: member.id, babyId: baby.id, name: 'Reminder', triggerType: 'cron', triggerConfig: '{}', notifyTitle: 'Test' },
  })
  await prisma.reminderExecution.create({
    data: { ruleId: rule.id, userId: member.id, fireKey: 'test', status: 'DISPATCHED', context: '{}', evaluatedAt: new Date() },
  })
  const endpoint = await prisma.webhookEndpoint.create({
    data: { userId: member.id, url: 'https://example.com/test', events: '["*"]', secret: 'test-only' },
  })
  context.after(() => prisma.webhookEndpoint.delete({ where: { id: endpoint.id } }))
  const event = await prisma.webhookEvent.create({
    data: {
      id: 'pending-event', userId: member.id, type: 'feeding.created', summary: 'Test',
      payload: JSON.stringify({ type: 'feeding.created', userId: member.id, data: { babyId: baby.id } }),
      deliveries: { create: [{ endpointId: endpoint.id }] },
    },
    include: { deliveries: true },
  })
  const members = load('../app/api/babies/[id]/members/[userId]/route.ts')
  const subscription = await prisma.rssSubscription.create({
    data: { userId: member.id, babyId: baby.id, name: 'Family', tokenHash: 'test-only' },
  })
  const result = await members.DELETE(request('DELETE'), { params: { id: baby.id, userId: member.id } })
  assert.equal(result.status, 200)
  const logs = load('../app/api/reminders/logs/route.ts')
  assert.equal((await (await logs.GET(request('GET', undefined, member))).json()).total, 0)
  const rss = load('../app/api/rss-subscriptions/route.ts')
  assert.deepEqual(await (await rss.GET(request('GET', undefined, member))).json(), [])
  assert.equal((await prisma.rssSubscription.findUnique({ where: { id: subscription.id } })).active, false)
  assert.ok((await prisma.babyInvite.findUnique({ where: { id: invite.id } })).revokedAt)
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => new Response())
  await load('../lib/webhook-runner.ts').attemptWebhookDelivery(event.deliveries[0].id)
  assert.equal(fetchMock.mock.callCount(), 0)
  const cancelled = await prisma.webhookDelivery.findUnique({ where: { id: event.deliveries[0].id } })
  assert.equal(cancelled.status, 'CANCELLED')
  const { emitWebhookEvent } = load('../lib/webhook-service.ts')
  await emitWebhookEvent(member.id, 'reminder.fired', { data: { babyId: baby.id, ruleId: rule.id, triggerType: 'cron' } })
  const recipients = await prisma.webhookEvent.findMany({ where: { type: 'reminder.fired' } })
  assert.deepEqual(recipients.map(item => item.userId), [owner.id])
})

test('WeChat registration, family selection, returning login and logout share one session contract', async context => {
  const baby = await createBaby()
  const login = load('../app/api/auth/wechat/login/route.ts')
  const register = load('../app/api/auth/wechat/register/route.ts')
  const logout = load('../app/api/auth/wechat/logout/route.ts')
  const refresh = load('../app/api/auth/wechat/refresh/route.ts')
  context.mock.method(globalThis, 'fetch', async () => Response.json({ openid: 'guest-open-id' }))
  await prisma.siteSettings.create({ data: { key: 'allowRegistration', value: 'false' } })
  const start = await login.POST(request('POST', { code: 'first' }, null))
  const { status, bindTicket } = await start.json()
  assert.equal(status, 'bind-required')
  const closed = await register.POST(request('POST', { bindTicket }, null))
  assert.equal(closed.status, 403)
  const invite = await prisma.babyInvite.create({
    data: { babyId: baby.id, createdBy: owner.id, role: 'VIEWER', code: 'aabbcc112233' },
  })
  const created = await register.POST(request('POST', { bindTicket, inviteCode: invite.code }, null))
  assert.equal(created.status, 201)
  const account = await created.json()
  assert.equal(account.user.activeBabyId, baby.id)
  const returning = await (await login.POST(request('POST', { code: 'second' }, null))).json()
  assert.deepEqual(returning.user, account.user)
  const headers = { Authorization: `Bearer ${returning.accessToken}` }
  const details = await (await profile.GET(request('GET', undefined, null, headers))).json()
  assert.equal(details.hasPassword, false)
  assert.equal(details.wechatBound, true)
  assert.equal('password' in details, false)
  assert.equal('authIdentities' in details, false)
  const body = { babyId: baby.id, startTime: new Date().toISOString(), type: 'FORMULA', formulaAmount: 60 }
  const feeding = load('../app/api/feeding/route.ts')
  assert.equal((await feeding.POST(request('POST', body, null, headers))).status, 403)
  const token = { refreshToken: returning.refreshToken }
  assert.equal((await logout.POST(request('POST', token, null))).status, 200)
  assert.equal((await refresh.POST(request('POST', token, null))).status, 401)
  await prisma.siteSettings.delete({ where: { key: 'allowRegistration' } })
})

test('email binding returns the selected baby and password changes revoke both tokens', async () => {
  const baby = await createBaby()
  const email = 'binding@example.com'
  const password = randomBytes(16).toString('hex') + 'a1'
  const existing = await prisma.user.create({
    data: {
      name: 'Web', email, password: await bcrypt.hash(password, 4), activeBabyId: baby.id,
      babyMemberships: { create: { babyId: baby.id, role: 'EDITOR' } },
      authIdentities: { create: { provider: 'wechat-miniprogram', appId: 'other-app', openId: 'web' } },
    },
  })
  assert.equal((await (await profile.GET(request('GET', undefined, existing))).json()).wechatBound, false)
  const bind = load('../app/api/auth/wechat/bind-existing/route.ts')
  const bindTicket = signBindTicket({ appId: 'test-app', openId: 'web' })
  const result = await bind.POST(request('POST', { email, password, bindTicket }, null))
  assert.equal(result.status, 200)
  const bound = await result.json()
  assert.deepEqual(bound.user, { id: existing.id, email, name: 'Web', activeBabyId: baby.id })
  const headers = { Authorization: `Bearer ${bound.accessToken}` }
  const details = await (await profile.GET(request('GET', undefined, null, headers))).json()
  assert.ok(details.wechatBound && details.hasPassword)
  const changePassword = load('../app/api/user/password/route.ts')
  const changed = await changePassword.PUT(request('PUT', { currentPassword: password, newPassword: `${password}x` }, null, headers))
  assert.equal(changed.status, 200)
  assert.equal((await profile.GET(request('GET', undefined, null, headers))).status, 401)
  assert.equal(await rotateRefreshToken(bound.refreshToken), null)
})

test('a shared reminder reaches a current member and cannot carry logs to another baby', async context => {
  const baby = await createBaby()
  const other = await createBaby()
  const rule = await prisma.reminderRule.create({
    data: { userId: owner.id, babyId: baby.id, name: 'Test', triggerType: 'cron', triggerConfig: '{}', notifyTitle: 'Test' },
  })
  await prisma.reminderExecution.create({
    data: { ruleId: rule.id, userId: owner.id, fireKey: 'shared', status: 'DISPATCHED', context: '{}', evaluatedAt: new Date() },
  })
  const edit = load('../app/api/reminders/[id]/route.ts')
  const result = await edit.PUT(request('PUT', { babyId: other.id }), { params: { id: rule.id } })
  assert.equal(result.status, 409)
  const endpoint = await prisma.webhookEndpoint.create({
    data: { userId: member.id, url: 'https://example.com/shared', events: '["*"]', secret: 'test-only' },
  })
  context.after(() => prisma.webhookEndpoint.delete({ where: { id: endpoint.id } }))
  const event = await prisma.webhookEvent.create({
    data: {
      id: 'shared-event', userId: member.id, type: 'reminder.fired', summary: 'Reminder',
      payload: JSON.stringify({
        userId: member.id, type: 'reminder.fired',
        data: { ruleId: rule.id, babyId: baby.id, triggerType: 'cron' },
      }),
      deliveries: { create: [{ endpointId: endpoint.id, nextRetryAt: new Date(0) }] },
    },
    include: { deliveries: true },
  })
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => new Response())
  await load('../lib/webhook-runner.ts').attemptWebhookDelivery(event.deliveries[0].id)
  assert.equal(fetchMock.mock.callCount(), 1)
})

test('a membership downgrade during moderation prevents the pending write', async context => {
  const baby = await createBaby()
  await prisma.authIdentity.create({
    data: { userId: member.id, provider: 'wechat-miniprogram', appId: 'test-app', openId: 'member-open-id' },
  })
  const feeding = load('../app/api/feeding/route.ts')
  process.env.WECHAT_CONTENT_SECURITY = 'true'
  context.after(() => { process.env.WECHAT_CONTENT_SECURITY = 'false' })
  let submitted
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.includes('/cgi-bin/token?')) return Response.json({ access_token: 'test-only' })
    submitted = JSON.parse(options.body)
    await prisma.babyMember.update({
      where: { babyId_userId: { babyId: baby.id, userId: member.id } }, data: { role: 'VIEWER' },
    })
    return Response.json({ errcode: 0, result: { suggest: 'pass' } })
  })
  const response = await feeding.POST(request('POST', {
    babyId: baby.id, startTime: new Date().toISOString(), type: 'FORMULA', formulaAmount: 90, notes: '备注', solidFoodName: 'unused',
  }, member))
  assert.equal(submitted?.openid, 'member-open-id')
  assert.equal(submitted?.content, '备注')
  assert.equal(response.status, 403)
  assert.equal(await prisma.feedingRecord.count({ where: { babyId: baby.id } }), 0)
})

test('sleep reminders skip stale or superseded timers and overlong completed sleeps', async () => {
  const { getIntervalSourceSnapshot } = load('../lib/reminder-rescheduler.ts')
  const baby = await createBaby()
  const now = new Date('2026-12-19T12:00:00Z')
  const rule = {
    babyId: baby.id,
    triggerConfig: JSON.stringify({ sourceType: 'health', intervalMinutes: 90, filterCondition: { type: ['SLEEP'] } }),
  }
  const add = (start, end = null) => prisma.healthRecord.create({
    data: {
      type: 'SLEEP', babyId: baby.id, recordedAt: new Date(start),
      sleepStartTime: new Date(start), sleepEndTime: end ? new Date(end) : null,
    },
  })
  await add('2026-12-17T01:00Z')
  assert.equal((await getIntervalSourceSnapshot(rule, prisma, now)).ongoing, false)
  await add('2026-12-19T06:00Z')
  const closed = await add('2026-12-19T06:05Z', '2026-12-19T08:00Z')
  await add('2026-12-17T01:00Z', '2026-12-19T09:00Z')
  const snapshot = await getIntervalSourceSnapshot(rule, prisma, now)
  assert.equal(snapshot.ongoing, false)
  assert.equal(snapshot.sourceRecordId, closed.id)
  await add('2026-12-19T08:00Z')
  assert.equal((await getIntervalSourceSnapshot(rule, prisma, now)).ongoing, true)
})

test('Web SSR and the shared HTTP dashboard agree on sleep, supplements, feeding, records and memo dates', async () => {
  const { getDashboardForBaby } = load('../lib/server-dashboard.ts')
  const { fetchDashboard } = load('../lib/dashboard.ts')
  const baby = await createBaby()
  const date = '2026-04-02'
  const start = new Date('2026-04-01T21:10:00+08:00')
  const wake = new Date('2026-04-02T06:50:00+08:00')
  await prisma.healthRecord.createMany({ data: [
    { babyId: baby.id, type: 'SLEEP', sleepStartTime: start, sleepEndTime: wake, recordedAt: wake },
    { babyId: baby.id, type: 'AD_VITAMIN', adGiven: false, vitaminDGiven: true, recordedAt: wake },
    { babyId: baby.id, type: 'DIAPER', diaperType: 'BOTH', recordedAt: wake },
  ] })
  await prisma.feedingRecord.createMany({ data: [
    { babyId: baby.id, type: 'FORMULA', formulaAmount: 95, startTime: wake },
    { babyId: baby.id, type: 'SOLID_FOOD', solidFoodName: '米粉', startTime: new Date('2026-04-02T12:10:00+08:00') },
  ] })
  await prisma.memo.create({ data: {
    babyId: baby.id, title: '备忘', scheduledAt: new Date('2026-04-05T23:59:00+08:00'),
  } })
  const server = await getDashboardForBaby(baby.id, date)
  const read = async path => {
    const endpoint = path.startsWith('/api/stats/day?') ? load('../app/api/stats/day/route.ts')
      : path.startsWith('/api/feeding?') ? load('../app/api/feeding/route.ts') : load('../app/api/memo/route.ts')
    const result = await endpoint.GET(new NextRequest(`http://localhost:3000${path}`, { headers: request('GET').headers }))
    assert.equal(result.status, 200)
    return result.json()
  }
  const http = await fetchDashboard(read, baby.id, date)
  for (const data of [server, http]) {
    assert.equal(data.summary.sleepCycle.totalMinutes, 580)
    assert.equal(data.summary.adGiven, false)
    assert.equal(data.summary.vitaminDGiven, true)
    assert.equal(data.summary.peeCount, 1)
    assert.equal(data.summary.poopCount, 1)
    assert.equal(data.summary.totalFormulaAmount, 95)
    assert.equal(data.lastMilk, wake.toISOString())
    assert.equal(data.memos[0].due, '3天后')
    assert.equal(data.records[0].title, '米粉')
    assert.ok(data.records.some(item => item.title === '睡眠 (21:10-06:50 9小时40分)'))
  }
  assert.deepEqual(server.records, http.records)
  assert.deepEqual(server.memos, http.memos)
  const nextDate = '2026-04-03'
  for (const day of [await getDashboardForBaby(baby.id, nextDate), await fetchDashboard(read, baby.id, nextDate)]) {
    assert.equal(day.lastMilk, wake.toISOString())
    assert.equal(day.summary.lastMilkFeedingTime, null)
    assert.equal(day.summary.milkMl, null)
    assert.deepEqual(day.records, [])
  }
})

test('partial health edits close sleep and preserve unrelated fields without requiring tooth codes', async () => {
  const { PUT } = load('../app/api/health/[id]/route.ts')
  const { id: babyId } = await createBaby()
  const recordedAt = new Date()
  const edit = (id, data) => PUT(new NextRequest(`http://localhost:3000/api/health/${id}?babyId=${babyId}`, {
    method: 'PUT', headers: request('GET').headers, body: JSON.stringify(data),
  }), { params: { id } })
  const sleep = await prisma.healthRecord.create({
    data: { babyId, type: 'SLEEP', recordedAt, sleepStartTime: new Date(recordedAt.getTime() - 3600000) },
  })
  const end = new Date(recordedAt.getTime() + 1000).toISOString()
  const closed = await edit(sleep.id, { sleepEndTime: end })
  assert.equal(closed.status, 200)
  assert.equal((await closed.json()).recordedAt, end)
  const measurement = await prisma.healthRecord.create({ data: { babyId, type: 'WEIGHT', weight: 8, recordedAt } })
  const updated = await edit(measurement.id, { notes: 'test' })
  assert.equal(updated.status, 200)
  assert.equal((await updated.json()).weight, 8)
  assert.equal((await edit(measurement.id, { type: 'TOOTH_ERUPTION' })).status, 400)
  assert.equal((await edit(measurement.id, { type: 'TOOTH_ERUPTION', toothCodes: ['51'] })).status, 200)
  const retained = await edit(measurement.id, { notes: 'updated' })
  assert.equal(retained.status, 200)
  assert.deepEqual((await retained.json()).toothEruptions.map(item => item.toothCode), ['51'])
  assert.equal((await edit(measurement.id, { toothCodes: [] })).status, 400)
})

test('shared composer writes through authenticated routes and refreshes family data and preferences', async () => {
  const { createComposerDraft } = load('../lib/record-types.ts')
  const { saveRecord, undoRecord } = load('../lib/record-client.ts')
  const { startSleep, cancelSleep, wakeDraft } = load('../lib/record-timer.ts')
  const { quickRecordSettings } = load('../lib/quick-record-client.ts')
  const { toBeijingDatetimeLocal } = load('../lib/time.ts')
  const { fetchDashboard } = load('../lib/dashboard.ts')
  const { id: babyId } = await createBaby()
  await prisma.baby.update({ where: { id: babyId }, data: { birthDate: new Date('2025-01-01') } })
  const client = user => async (path, { method = 'GET', data, onSuccessStatus } = {}) => {
    const url = new URL(path, 'http://localhost:3000')
    const id = url.pathname.match(/^\/api\/health\/([^/]+)$/)?.[1]
    const route = load(`../app${id ? '/api/health/[id]' : url.pathname}/route.ts`)
    const response = await route[method](new NextRequest(url, {
      method, headers: request('GET', undefined, user).headers, body: JSON.stringify(data),
    }), { params: { id } })
    const result = await response.json()
    if (!response.ok) throw new Error(`${method} ${url.pathname} ${response.status} ${result.error}`)
    onSuccessStatus?.(response.status)
    return result
  }
  const editor = client(member)
  const parent = client(owner)
  const now = Date.now()
  const time = minutes => toBeijingDatetimeLocal(new Date(now - minutes * 60000).toISOString())
  const make = values => ({ ...createComposerDraft(babyId, time(0)), ...values })
  const shortcuts = ['SLEEP', 'DIAPER', 'FORMULA', 'GROUP_HEALTH']
  await quickRecordSettings(editor, shortcuts)
  assert.deepEqual(await quickRecordSettings(editor), shortcuts)
  assert.notDeepEqual(await quickRecordSettings(parent), shortcuts)
  for (const [type, fields] of [
    ['FORMULA', { formulaAmount: '120' }],
    ['BREAST_MILK_BOTTLE', { breastMilkAmount: '90' }],
    ['BREAST_MILK', { leftBreastDuration: '8', rightBreastDuration: '5' }],
    ['SOLID_FOOD', { solidFoodName: '米粉', solidFoodAmount: '20g' }],
    ['DIAPER', { diaperType: 'BOTH' }],
    ['AD_VITAMIN', { adGiven: false, vitaminDGiven: true }],
    ['MEMO', { memoTitle: '复查提醒' }],
    ['WEIGHT', { weight: '8.5' }],
    ['HEIGHT', { height: '65' }],
    ['TEMPERATURE', { temperature: '36.5' }],
    ['MEDICATION', { medicationName: '测试药品' }],
    ['VACCINE', { vaccineName: '测试疫苗', vaccineDoseNumber: '1', vaccineTotalDoses: '2' }],
    ['CUSTOM', { customName: '散步' }],
    ['TOOTH_ERUPTION', { toothCodes: ['51'] }],
  ]) {
    const saved = await saveRecord(editor, type, make(fields))
    assert.ok(saved.id)
    assert.equal(saved.babyId, babyId)
  }
  const timer = await startSleep(editor, babyId, time(55))
  await assert.rejects(startSleep(parent, babyId), /已有进行中/)
  const wake = wakeDraft(babyId, new Date(timer.startedAt).toISOString(), timer.recordId, time(15))
  const snapshot = await editor(`/api/health?babyId=${babyId}&type=SLEEP&date=${time(0).slice(0, 10)}`)
  const staleEditor = (path, options) => options ? editor(path, options) : snapshot
  const result = await saveRecord(parent, 'SLEEP', wake)
  assert.equal(result.id, timer.recordId)
  assert.equal(result.isUpdate, true)
  await assert.rejects(saveRecord(editor, 'SLEEP', wake), /已结束/)
  await assert.rejects(cancelSleep(editor, babyId, timer.recordId), /已结束/)
  await assert.rejects(saveRecord(staleEditor, 'SLEEP', { ...wake, sleepEndTime: time(10) }), /PUT .* 409/)
  await assert.rejects(cancelSleep(staleEditor, babyId, timer.recordId), /DELETE .* 409/)
  const history = await editor(`/api/health/${timer.recordId}?babyId=${babyId}`, { method: 'PUT', data: { notes: '补记' } })
  assert.equal(history.notes, '补记')
  assert.equal(toBeijingDatetimeLocal(history.sleepEndTime), wake.sleepEndTime)
  const another = await startSleep(parent, babyId, time(5))
  await cancelSleep(editor, babyId, another.recordId)
  assert.equal(await prisma.healthRecord.count({ where: { babyId, type: 'SLEEP' } }), 1)
  const day = await fetchDashboard(parent, babyId, time(0).slice(0, 10))
  assert.equal(day.summary.totalFormulaAmount, 120)
  assert.equal(day.summary.totalBreastMilkAmount, 90)
  assert.equal(day.summary.totalBreastDuration, 13)
  assert.equal(day.summary.solidFoodCount, 1)
  assert.equal(day.summary.peeCount, 1)
  assert.equal(day.summary.poopCount, 1)
  assert.equal(day.summary.adGiven, false)
  assert.equal(day.summary.vitaminDGiven, true)
  assert.equal(day.summary.activeOngoingSleep, null)
  assert.equal(day.memos[0].title, '复查提醒')
  const open = await saveRecord(editor, 'SLEEP', make({ sleepStartTime: time(7) }))
  assert.equal(open.undo, 'cancelSleep')
  const merged = await saveRecord(parent, 'SLEEP', make({ sleepStartTime: time(7), sleepEndTime: time(2) }))
  assert.equal(merged.id, open.id)
  assert.equal(merged.isUpdate, true)
  assert.equal(merged.undo, null)
  await assert.rejects(undoRecord(parent, merged), /无法撤销/)
  await assert.rejects(undoRecord(editor, open), /已结束/)
  assert.ok((await prisma.healthRecord.findUniqueOrThrow({ where: { id: open.id } })).sleepEndTime)
  await prisma.babyMember.update({ where: { babyId_userId: { babyId, userId: member.id } }, data: { role: 'VIEWER' } })
  await assert.rejects(saveRecord(editor, 'FORMULA', make({ formulaAmount: '100' })), /403/)
})
