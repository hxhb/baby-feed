import test, { beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { checkTextContent, checkUserTextContent } from '../lib/wechat-security.ts'

const envKeys = ['WECHAT_CONTENT_SECURITY', 'WECHAT_MINI_APP_ID', 'WECHAT_MINI_APP_SECRET']
const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]))
const rejected = { ok: false, reason: '内容未通过微信安全校验，请修改后重试' }

beforeEach(() => {
  process.env.WECHAT_CONTENT_SECURITY = 'true'
  process.env.WECHAT_MINI_APP_ID = 'test-app-id'
  process.env.WECHAT_MINI_APP_SECRET = 'test-app-secret'
})

afterEach(() => {
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = originalEnv[key]
    }
  }
})

test('disabled or unconfigured moderation skips WeChat requests and user lookup', async context => {
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected fetch')
  })

  delete process.env.WECHAT_CONTENT_SECURITY
  assert.deepEqual(await checkTextContent('宝宝', 'test-open-id'), { ok: true })
  assert.deepEqual(await checkUserTextContent('test-user', ['宝宝'], 1), { ok: true })

  process.env.WECHAT_CONTENT_SECURITY = 'true'
  delete process.env.WECHAT_MINI_APP_ID
  assert.deepEqual(await checkTextContent('宝宝', 'test-open-id'), { ok: true })
  assert.deepEqual(await checkUserTextContent('test-user', ['宝宝'], 1), { ok: true })
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('missing or blank openid skips WeChat requests', async context => {
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected fetch')
  })

  for (const options of [undefined, '', '  ', {}, { openId: null }, { openId: '' }, { openId: '  ' }]) {
    assert.deepEqual(await checkTextContent('宝宝', options), { ok: true })
  }
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('blank content skips WeChat requests and user lookup', async context => {
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected fetch')
  })

  assert.deepEqual(await checkTextContent('  \n ', 'test-open-id'), { ok: true })
  assert.deepEqual(await checkUserTextContent('test-user', ['', null, undefined, '  '], 2), { ok: true })
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('moderation sends trimmed and truncated text, v2, scene and openid', async context => {
  const fetchImpl = context.mock.fn(async () => Response.json({ errcode: 0, result: { suggest: 'pass' } }))
  const text = '宝宝'.repeat(1300)

  assert.deepEqual(await checkTextContent(`  ${text}  `, {
    openId: 'test-open-id',
    scene: 2,
    accessToken: 'test+token&value',
    fetchImpl,
  }), { ok: true })

  assert.equal(fetchImpl.mock.callCount(), 1)
  const [url, init] = fetchImpl.mock.calls[0].arguments
  assert.equal(url, 'https://api.weixin.qq.com/wxa/msg_sec_check?access_token=test%2Btoken%26value')
  assert.equal(init.method, 'POST')
  assert.deepEqual(JSON.parse(init.body), {
    content: text.slice(0, 2500),
    version: 2,
    scene: 2,
    openid: 'test-open-id',
  })
})

test('moderation rejects both legacy error code and v2 risky result', async () => {
  for (const data of [{ errcode: 87014 }, { errcode: 0, result: { suggest: 'risky' } }]) {
    assert.deepEqual(await checkTextContent('测试内容', {
      openId: 'test-open-id',
      accessToken: 'test-token',
      fetchImpl: async () => Response.json(data),
    }), rejected)
  }
})

test('moderation logs platform errors and network failures and fails open', async context => {
  const errorLog = context.mock.method(console, 'error', () => {})
  const options = { openId: 'test-open-id', accessToken: 'test-token' }

  assert.deepEqual(await checkTextContent('测试内容', {
    ...options,
    fetchImpl: async () => Response.json({ errcode: 40001, errmsg: 'invalid credential' }),
  }), { ok: true })

  assert.deepEqual(await checkTextContent('测试内容', {
    ...options,
    fetchImpl: async () => { throw new Error('network failure') },
  }), { ok: true })
  assert.equal(errorLog.mock.callCount(), 2)
})

test('legacy openid string signature uses profile scene by default', async context => {
  const fetchMock = context.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('/cgi-bin/token?')) {
      return Response.json({ access_token: 'test-token', expires_in: 7200 })
    }
    return Response.json({ errcode: 0, result: { suggest: 'pass' } })
  })

  assert.deepEqual(await checkTextContent('  宝宝  ', 'test-open-id'), { ok: true })
  assert.equal(fetchMock.mock.callCount(), 2)
  const [url, init] = fetchMock.mock.calls[1].arguments
  assert.equal(url, 'https://api.weixin.qq.com/wxa/msg_sec_check?access_token=test-token')
  assert.deepEqual(JSON.parse(init.body), {
    content: '宝宝',
    version: 2,
    scene: 1,
    openid: 'test-open-id',
  })
})
