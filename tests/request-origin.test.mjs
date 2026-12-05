import test from 'node:test'
import assert from 'node:assert/strict'
import { getTrustedOrigins, validateRequestOrigin } from '../lib/request-origin.ts'

const request = headers => new Request('http://internal-container:3000/api/rss-subscriptions', { headers })
const configuration = { nextAuthUrl: 'https://new.example.com' }

test('a copied database needs the new deployment origin, independent of internal container URL', () => {
  const browser = request({ Origin: 'https://new.example.com' })
  const old = validateRequestOrigin(browser, { nextAuthUrl: 'https://old.example.com' })
  assert.equal(old.valid, false)
  assert.match(old.error, /NEXTAUTH_URL/)
  assert.match(old.error, /重新创建容器/)
  assert.equal(validateRequestOrigin(browser, configuration).valid, true)
})

test('trusted origins are explicit, normalized deployment settings with optional additional domains', () => {
  const trusted = getTrustedOrigins({ nextAuthUrl: 'https://new.example.com/api/auth', corsAllowedOrigin: 'https://frontend.example.com', trustedOrigins: ' https://alias.example.com, https://new.example.com,https://test.example.com:8443 ' })
  assert.deepEqual([...trusted], ['https://new.example.com', 'https://frontend.example.com', 'https://alias.example.com', 'https://test.example.com:8443'])
  assert.equal(validateRequestOrigin(request({ Origin: 'https://alias.example.com' }), { ...configuration, trustedOrigins: 'https://alias.example.com' }).valid, true)
  assert.equal(validateRequestOrigin(request({ Origin: 'https://new.example.com:8443' }), configuration).valid, false)
  assert.equal(validateRequestOrigin(request({ Origin: 'http://new.example.com' }), configuration).valid, false)
})

test('Host and forwarded headers cannot turn an untrusted source into a trusted origin', () => {
  const result = validateRequestOrigin(request({ Origin: 'https://attacker.example', Host: 'attacker.example', 'X-Forwarded-Host': 'attacker.example', 'X-Forwarded-Proto': 'https', 'Sec-Fetch-Site': 'same-origin' }), configuration)
  assert.equal(result.valid, false)
  assert.equal(validateRequestOrigin(request({ Origin: 'null', Referer: 'https://new.example.com/settings' }), configuration).valid, false)
  assert.equal(validateRequestOrigin(request({ Origin: '', Referer: 'https://new.example.com/settings' }), configuration).valid, false)
})

test('referer is accepted only when Origin is absent and matches the configured origin', () => {
  assert.equal(validateRequestOrigin(request({ Referer: 'https://new.example.com/settings/rss' }), configuration).valid, true)
  assert.equal(validateRequestOrigin(request({ Referer: 'https://new.example.com.attacker.invalid/settings' }), configuration).valid, false)
  assert.equal(validateRequestOrigin(request({ Origin: 'https://attacker.invalid', Referer: 'https://new.example.com/settings' }), configuration).valid, false)
  assert.equal(validateRequestOrigin(request({}), configuration).valid, false)
})

test('invalid explicit settings fail closed and localhost is only a development default', () => {
  assert.deepEqual([...getTrustedOrigins({})], ['http://localhost:3000'])
  assert.equal(getTrustedOrigins({ nextAuthUrl: 'not-a-url', trustedOrigins: 'null, file:///tmp, https://user:password@example.com' }).size, 0)
})
