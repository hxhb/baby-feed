import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'

globalThis.__API_BASE_URL__ = 'https://test.invalid'
const load = createJiti(import.meta.url, {
  alias: { '@tarojs/taro': fileURLToPath(new URL('./fixtures/taro.mjs', import.meta.url)) },
  tryNative: false,
})
const taro = load('./fixtures/taro.mjs').default
const { apiRequest } = load('../miniprogram/src/services/api.ts')
const { wechatLogin, wechatLogout } = load('../miniprogram/src/services/auth.ts')
const { getSession, saveSession, clearSession } = load('../miniprogram/src/services/storage.ts')
const initial = { accessToken: 'first', refreshToken: 'original', expiresIn: 900 }
const next = { ...initial, refreshToken: 'rotated' }
const user = { id: 'member', activeBabyId: 'baby' }
const response = (statusCode, data) => ({ statusCode, data })

beforeEach(() => saveSession(initial, user))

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
