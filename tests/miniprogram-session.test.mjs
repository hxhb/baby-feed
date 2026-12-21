import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

globalThis.__API_BASE_URL__ = 'https://test.invalid'
const load = createJiti(import.meta.url, {
  alias: {
    '@tarojs/taro': fileURLToPath(new URL('./fixtures/taro.mjs', import.meta.url)),
    '@shared': fileURLToPath(new URL('../lib', import.meta.url)),
  },
  tryNative: false,
})
const taro = load('./fixtures/taro.mjs').default
const { apiRequest } = load('../miniprogram/src/services/api.ts')
const { wechatLogin, wechatLogout } = load('../miniprogram/src/services/auth.ts')
const family = load('../miniprogram/src/services/family.ts')
const { getSession, saveSession, clearSession } = load('../miniprogram/src/services/storage.ts')
const initial = { accessToken: 'first', refreshToken: 'original', expiresIn: 900 }
const next = { ...initial, refreshToken: 'rotated' }
const user = { id: 'member', activeBabyId: 'baby' }
const response = (statusCode, data) => ({ statusCode, data })

beforeEach(() => saveSession(initial, user))

test('breast timers survive re-entry and stay isolated by baby and authenticated user', () => {
  const { breastStorage } = load('../miniprogram/src/services/record-storage.ts')
  const { startBreast, switchSide, finishBreast, getBreastTimerSeconds } = load('../lib/record-timer.ts')
  const store = breastStorage(user.id, 'first')
  const start = Date.parse('2026-12-20T23:56:00+08:00')
  store.write(startBreast('first', 'left', start))
  assert.equal(breastStorage(user.id, 'second').read(), null)
  const resumed = breastStorage(user.id, 'first').read()
  const switched = switchSide(resumed, start + 300000)
  store.write(switched)
  assert.deepEqual(getBreastTimerSeconds(store.read(), start + 480000), { left: 300, right: 180 })
  assert.deepEqual(finishBreast(store.read(), start + 480000), {
    babyId: 'first', eventTime: '2026-12-20T23:56', leftBreastDuration: '5', rightBreastDuration: '3',
  })
  saveSession(next, { id: 'other' })
  assert.equal(store.read(), null)
  assert.equal(breastStorage('other', 'first').read(), null)
  assert.throws(() => store.write(null), /变更/)
  saveSession(initial, user)
  store.write(null)
  assert.equal(store.read(), null)
})

test('concurrent and late 401s use a single rotation even if access tokens match', async () => {
  const late = Promise.withResolvers()
  let rotations = 0
  let calls = 0
  taro.request = async ({ url, header }) => {
    if (url.endsWith('/refresh')) {
      rotations++
      assert.equal(header.Authorization, undefined)
      return response(200, next)
    }
    assert.equal(header.Authorization, 'Bearer first')
    calls++
    if (calls === 1) return late.promise
    return calls <= 3 ? response(401) : response(200, 'ok')
  }
  const first = apiRequest('/api/babies')
  await Promise.all([apiRequest('/api/babies'), apiRequest('/api/user/profile')])
  late.resolve(response(401))
  assert.equal(await first, 'ok')
  assert.equal(rotations, 1)
  assert.equal(getSession().refreshToken, next.refreshToken)
})

test('retryable refresh failures preserve the session and definitive rejection clears it', async () => {
  for (const status of [0, 429, 503, 401]) {
    taro.request = async ({ url }) => {
      if (!url.endsWith('/refresh')) return response(401)
      if (!status) throw new Error('offline')
      return response(status)
    }
    await assert.rejects(apiRequest('/api/babies'), { status })
    assert.equal(Boolean(getSession()), status !== 401)
  }
})

test('late profile and login responses cannot replace a newer account', async () => {
  const pending = Promise.withResolvers()
  taro.request = () => pending.promise
  const profile = apiRequest('/api/user/profile')
  const login = wechatLogin()
  saveSession(next, { id: 'other' })
  pending.resolve(response(200, { status: 'logged-in', ...initial, user }))
  await assert.rejects(profile, { status: 401 })
  await assert.rejects(login, { status: 409 })
  assert.equal(getSession().user.id, 'other')
})

test('logout waits for rotation and revokes the replacement token', async () => {
  const pending = Promise.withResolvers()
  const started = Promise.withResolvers()
  let revoked
  taro.request = async ({ url, data }) => {
    if (url.endsWith('/refresh')) {
      started.resolve()
      return pending.promise
    }
    if (url.endsWith('/logout')) {
      revoked = data.refreshToken
      return response(200, { success: true })
    }
    return response(401)
  }
  const query = apiRequest('/api/babies').catch(error => error)
  await started.promise
  const logout = wechatLogout()
  pending.resolve(response(200, next))
  await Promise.all([logout, query])
  assert.equal(revoked, next.refreshToken)
  assert.equal(getSession(), null)
})

test('a malformed successful login cannot establish a session', async () => {
  clearSession()
  taro.request = async () => response(200, '<html>login</html>')
  await assert.rejects(wechatLogin(), { status: 502 })
  assert.equal(getSession(), null)
})

test('multi-baby selection never guesses between siblings or keeps a removed baby', async () => {
  const babies = [{ id: 'first' }, { id: 'second' }]
  assert.equal(family.currentBaby([], 'missing'), undefined)
  assert.equal(family.currentBaby(babies, 'missing'), undefined)
  assert.equal(family.currentBaby(babies, null), undefined)
  assert.equal(family.currentBaby(babies, 'second'), babies[1])
  assert.equal(family.currentBaby(babies.slice(0, 1), null), babies[0])
  taro.request = async ({ url }) => response(200, url.endsWith('/profile') ? user : babies)
  const household = await family.loadHousehold()
  assert.equal(household.current, undefined)
  assert.equal(household.user.activeBabyId, null)
})

test('a failed selection does not change the session and successful switches keep profile flags', async () => {
  saveSession(initial, { ...user, hasPassword: false, wechatBound: true })
  taro.request = async () => response(404, { error: '宝宝不存在' })
  await assert.rejects(family.selectBaby('removed'), { status: 404 })
  assert.equal(getSession().activeBabyId, user.activeBabyId)
  taro.request = async ({ method, url, data }) => {
    assert.equal(method, 'PUT')
    assert.ok(url.endsWith('/api/user/profile'))
    return response(200, { ...user, ...data })
  }
  await family.selectBaby('second')
  assert.equal(getSession().activeBabyId, 'second')
  assert.equal(getSession().user.wechatBound, true)
  assert.equal(getSession().user.hasPassword, false)
})

test('only valid family codes can be shared and exhausted or expired invitations are hidden', async () => {
  const invite = { code: 'ABCDEF123456', expiresAt: '2026-12-21T12:00:00+08:00', maxUses: 1, usedCount: 0 }
  const now = Date.parse(invite.expiresAt)
  assert.equal(family.inviteAvailable(invite, now - 1), true)
  assert.equal(family.inviteAvailable(invite, now), false)
  assert.equal(family.inviteAvailable({ ...invite, usedCount: 1 }, now - 1), false)
  assert.equal(family.inviteAvailable({ ...invite, expiresAt: null, maxUses: 0, usedCount: 4 }, now), true)
  assert.equal(family.invitationPath(` ${invite.code} `), '/pages/join/index?code=abcdef123456')
  for (const code of ['a'.repeat(32), 'abc', 'abcdef123456&role=OWNER']) {
    assert.equal(family.invitationPath(code), '/pages/home/index')
    await assert.rejects(family.acceptInvite(code), /12 位/)
  }
})

test('family client uses scoped routes and never auto-accepts an invitation while reading', async () => {
  const calls = []
  taro.request = async ({ url, method, data, header }) => {
    assert.ok(header.Authorization)
    calls.push([new URL(url).pathname, method, data])
    return response(200, { babyId: 'baby', members: [], invites: [] })
  }
  await family.loadFamily('baby')
  await family.createInvite('baby', 'VIEWER', 7)
  await family.acceptInvite('ABCDEF123456')
  await family.editMember('baby', 'guest', { role: 'EDITOR' })
  await family.editMember('baby', 'guest', { relationLabel: null })
  await family.removeMember('baby', 'guest')
  await family.revokeInvite('baby', 'invite')
  assert.deepEqual(calls, [
    ['/api/babies/baby/members', 'GET', undefined],
    ['/api/babies/baby/invites', 'POST', { role: 'VIEWER', expiresInDays: 7 }],
    ['/api/baby-invites/accept', 'POST', { code: 'abcdef123456' }],
    ['/api/babies/baby/members/guest', 'PATCH', { role: 'EDITOR' }],
    ['/api/babies/baby/members/guest', 'PATCH', { relationLabel: null }],
    ['/api/babies/baby/members/guest', 'DELETE', undefined],
    ['/api/babies/baby/invites/invite', 'DELETE', undefined],
  ])
})
