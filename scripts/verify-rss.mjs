// Run after npm run build. Uses a temporary database and a dedicated local server.
import assert from 'node:assert/strict'
import { mkdtemp, access, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { createClient } from '@libsql/client'

await access('.next/BUILD_ID').catch(() => { throw new Error('请先运行 npm run build') })
const require = createRequire(import.meta.url)
const { encode } = require('next-auth/jwt')
const password = 'Rss-test-password-2026'
const passwordHash = require('bcryptjs').hashSync(password, 4)
const directory = await mkdtemp(join(tmpdir(), 'baby-feed-rss-'))
const databaseUrl = `file:${join(directory, 'rss.db')}`
const listener = createServer()
await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve))
const port = listener.address().port
await new Promise(resolve => listener.close(resolve))
const origin = `http://127.0.0.1:${port}`
const authSecret = randomBytes(32).toString('hex')
const env = { ...process.env, DATABASE_URL: databaseUrl, NEXTAUTH_URL: origin, NEXTAUTH_SECRET: authSecret, REMINDER_ENABLED: 'false', TRUSTED_ORIGINS: 'https://alias.example.invalid', NODE_ENV: 'production' }
const client = createClient({ url: databaseUrl })
const id = () => `c${randomBytes(12).toString('hex')}`
const hash = token => createHash('sha256').update(token).digest('hex')
let server
let serverLog = ''
let checks = 0

try {
  for (let index = 0; index < 2; index++) {
    const migration = spawnSync(process.execPath, ['scripts/migrate.mjs'], { env, encoding: 'utf8' })
    assert.equal(migration.status, 0, migration.stderr)
  }
  const users = []
  for (let index = 0; index < 2; index++) {
    const userId = id()
    const key = `bfk_${randomBytes(32).toString('hex')}`
    const now = new Date().toISOString()
    await client.execute({
      sql: 'INSERT INTO "User" (id,email,name,password,createdAt,updatedAt) VALUES (?,?,?,?,?,?)',
      args: [userId, `rss-${index}@example.invalid`, `Test ${index}`, passwordHash, now, now],
    })
    await client.execute({
      sql: 'INSERT INTO "ApiKey" (id,name,prefix,keyHash,userId,createdAt) VALUES (?,?,?,?,?,?)',
      args: [id(), 'RSS verification', key.slice(0, 12), hash(key), userId, now],
    })
    users.push({ id: userId, key, email: `rss-${index}@example.invalid` })
  }
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { serverLog = (serverLog + chunk.toString()).slice(-8000) })
  let ready = false
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`测试服务器已退出：${serverLog}`)
    try { ready = (await fetch(`${origin}/api/site/registration-status`)).ok } catch { /* starting */ }
    if (ready) break
    await delay(100)
  }
  assert.ok(ready, `测试服务器未启动：${serverLog}`)

  async function call(path, { user = users[0], method = 'GET', body, cookie, expected = 200, ...rest } = {}) {
    const response = await fetch(`${origin}${path}`, {
      method, redirect: 'manual',
      headers: { ...(user ? { Authorization: `Bearer ${user.key}` } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...rest.headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    assert.equal(response.status, expected, `${method} ${path.split('?')[0]}: expected ${expected}, got ${response.status}: ${(await response.clone().text()).slice(0, 300)}`)
    checks++
    return response
  }
  const babies = []
  for (const user of users) {
    babies.push(await (await call('/api/babies', { user, method: 'POST', body: { name: `宝宝 ${babies.length}`, birthDate: '2026-01-01', gender: 'MALE' }, expected: 201 })).json())
  }
  const otherOwnedBaby = await (await call('/api/babies', { method: 'POST', body: { name: 'Another owned baby', birthDate: '2026-01-01', gender: 'FEMALE' }, expected: 201 })).json()
  await client.execute({ sql: 'UPDATE User SET activeBabyId=? WHERE id=?', args: [otherOwnedBaby.id, users[0].id] })
  const config = { name: '私密日报 <&>', feedDays: 3, compareDays: 3, includeToday: false, active: true }
  const create = async (babyId = babies[0].id) => (await call('/api/rss-subscriptions', { method: 'POST', body: { babyId, ...config }, expected: 201 })).json()
  const subscription = await create()
  assert.ok(subscription.token.startsWith('bfr_'))
  assert.equal('tokenHash' in subscription, false)
  const path = `/api/rss/feeding/${subscription.id}`
  const url = token => `${path}?token=${token}`
  const cookieToken = await encode({ token: { id: users[0].id, email: 'rss-0@example.invalid', name: 'Test', role: 'USER', passwordVersion: 0 }, secret: authSecret })
  const cookie = `next-auth.session-token=${cookieToken}`

  await call(path, { user: null, expected: 401 })
  await call(path, { user: null, cookie, expected: 401 })
  await call(url(users[0].key), { user: null, expected: 401 })
  await call(url('bfr_' + '0'.repeat(64)), { user: null, expected: 401 })
  await call('/api/rss-subscriptions', { method: 'POST', body: { ...config, babyId: babies[1].id }, expected: 404 })
  await call('/api/rss-subscriptions', { method: 'POST', body: { ...config, babyId: babies[0].id, feedDays: 1000 }, expected: 400 })
  for (const method of ['PUT', 'POST', 'DELETE']) {
    await call(`/api/rss-subscriptions/${subscription.id}`, { user: users[1], method, ...(method === 'PUT' ? { body: config } : {}), expected: 404 })
  }
  await call(`/api/rss-subscriptions/${subscription.id}`, { user: null, cookie, method: 'PUT', body: config, expected: 403 })
  await call(`/api/rss-subscriptions/${subscription.id}`, { user: null, cookie, method: 'PUT', body: config, headers: { Origin: 'https://untrusted.invalid' }, expected: 403 })
  await call(`/api/rss-subscriptions/${subscription.id}`, { user: null, cookie, method: 'PUT', body: config, headers: { Origin: origin } })
  await call(`/api/rss-subscriptions/${subscription.id}`, { user: null, cookie, method: 'PUT', body: config, headers: { Origin: 'https://alias.example.invalid' } })
  const wrongOrigin = await call(`/api/rss-subscriptions/${subscription.id}`, { user: null, cookie, method: 'PUT', body: config, headers: { Origin: 'https://wrong.example.invalid', 'X-Forwarded-Host': 'wrong.example.invalid', 'X-Forwarded-Proto': 'https' }, expected: 403 })
  assert.match((await wrongOrigin.json()).error, /NEXTAUTH_URL/)

  const list = await (await call('/api/rss-subscriptions')).json()
  assert.equal(list.length, 1)
  assert.equal('token' in list[0], false)
  assert.equal('tokenHash' in list[0], false)
  assert.deepEqual(await (await call('/api/rss-subscriptions', { user: users[1] })).json(), [])

  const yesterday = new Date(Date.now() - 86_400_000)
  await call('/api/feeding', { method: 'POST', body: { babyId: babies[0].id, type: 'FORMULA', startTime: yesterday.toISOString(), formulaAmount: 123 }, expected: 201 })
  await call('/api/feeding', { user: users[1], method: 'POST', body: { babyId: babies[1].id, type: 'FORMULA', startTime: yesterday.toISOString(), formulaAmount: 987 }, expected: 201 })
  const beijing = value => new Date(value.getTime() + 8 * 3600000).toISOString().slice(0, 10)
  const date = beijing(yesterday)
  const priorDate = beijing(new Date(yesterday.getTime() - 86400000))
  const emptyDate = beijing(new Date(yesterday.getTime() - 10 * 86400000))
  const at = time => `${date}T${time}:00+08:00`
  for (const body of [
    { type: 'DIAPER', diaperType: 'BOTH', diaperStatus: 'RSS diaper observation', recordedAt: at('06:00') },
    { type: 'DIAPER', diaperType: 'PEE', recordedAt: at('08:00') },
    { type: 'TEMPERATURE', temperature: 37.2, recordedAt: at('09:00') },
    { type: 'TEMPERATURE', temperature: 37.8, recordedAt: at('10:00') },
    { type: 'AD_VITAMIN', adGiven: true, vitaminDGiven: false, recordedAt: at('11:00') },
    { type: 'HEIGHT', height: 63.2, recordedAt: at('12:00') },
    { type: 'MEDICATION', medicationName: 'RSS medicine', medicationDose: '1 ml', recordedAt: at('13:00') },
    { type: 'VACCINE', vaccineName: 'RSS vaccine', vaccineDoseNumber: 2, vaccineTotalDoses: 3, recordedAt: at('14:00') },
    { type: 'TOOTH_ERUPTION', toothCodes: ['71'], recordedAt: at('15:00') },
    { type: 'CUSTOM', customName: 'RSS status', notes: '<img src=x onerror=alert(1)>', recordedAt: at('16:00') },
    { type: 'WEIGHT', weight: 6.2, recordedAt: new Date(yesterday.getTime() - 40 * 86400000).toISOString() },
    { type: 'SLEEP', sleepStartTime: `${priorDate}T23:00:00+08:00`, sleepEndTime: at('02:00'), recordedAt: new Date().toISOString() },
  ]) await call('/api/health', { method: 'POST', body: { babyId: babies[0].id, ...body }, expected: 201 })
  await call('/api/health', { user: users[1], method: 'POST', body: { babyId: babies[1].id, type: 'CUSTOM', customName: 'OTHER TENANT PRIVATE HEALTH', recordedAt: at('12:00') }, expected: 201 })
  await call('/api/health', { method: 'POST', body: { babyId: otherOwnedBaby.id, type: 'CUSTOM', customName: 'WRONG BABY NOTE', recordedAt: at('12:00') }, expected: 201 })
  const timeline = await call(`/timeline?babyId=${babies[0].id}&date=${date}`, { user: null, cookie })
  const timelineHtml = await timeline.text()
  assert.ok(timelineHtml.includes(`value="${date}"`))
  assert.doesNotMatch(timelineHtml, /OTHER TENANT PRIVATE HEALTH|WRONG BABY NOTE/)
  const emptyTimeline = await call(`/timeline?babyId=${babies[0].id}&date=${emptyDate}`, { user: null, cookie })
  assert.ok((await emptyTimeline.text()).includes(`value="${emptyDate}"`))
  await call(`/timeline?babyId=${babies[1].id}&date=${date}`, { user: null, cookie, expected: 404 })
  if (process.argv.includes('--browser')) {
    const { verifyRssTimelineInBrowser } = await import('./verify-rss-browser.mjs')
    await verifyRssTimelineInBrowser({ origin, cookie: cookieToken, babyId: babies[0].id, date, emptyDate, email: users[0].email, password })
  }
  const feed = await call(url(subscription.token), { user: null })
  assert.match(feed.headers.get('content-type'), /application\/rss\+xml/)
  assert.match(feed.headers.get('cache-control'), /no-store/)
  assert.match(feed.headers.get('x-robots-tag'), /noindex/)
  assert.equal(feed.headers.get('referrer-policy'), 'no-referrer')
  const xml = await feed.text()
  assert.equal((xml.match(/<item>/g) || []).length, 3)
  assert.match(xml, /123 ml/)
  assert.doesNotMatch(xml, /987 ml|token=|bfr_/)
  assert.doesNotMatch(xml, /OTHER TENANT PRIVATE HEALTH|WRONG BABY NOTE|\/stats/)
  const firstEntry = xml.match(/<item>(.*?)<\/item>/s)[1]
  const firstLink = firstEntry.match(/<link>(.*?)<\/link>/)[1].replace(/&amp;/g, '&')
  const target = new URL(firstLink)
  assert.equal(target.pathname, '/timeline')
  assert.equal(target.searchParams.get('babyId'), babies[0].id)
  assert.equal(target.searchParams.get('date'), date)
  const description = firstEntry.match(/<description>(.*?)<\/description>/s)[1]
  const readerHtml = description.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  assert.doesNotMatch(readerHtml, /<img |\bstyle=|\bclass=|<(?:dl|dd|dt|div|span)\b/)
  for (const value of ['尿 2 次、便 1 次', '37.2–37.8 °C', '6.2 kg', '63.2 cm', 'RSS medicine', 'RSS vaccine', '左下门牙', '2 小时']) assert.ok(readerHtml.includes(value), value)

  const html = await call(url(subscription.token), { user: null, headers: { Accept: 'text/html,application/xml;q=0.9,*/*;q=0.8' } })
  assert.match(html.headers.get('content-type'), /text\/html/)
  assert.match(html.headers.get('vary'), /Accept/)
  assert.equal(html.headers.get('referrer-policy'), 'no-referrer')
  const page = await html.text()
  assert.match(page, /复制 RSS 订阅链接/)
  assert.match(page, /123 ml/)
  assert.doesNotMatch(page, /987 ml|token=|bfr_|OTHER TENANT PRIVATE HEALTH|WRONG BABY NOTE/)
  const explicitXml = await call(url(subscription.token) + '&format=xml', { user: null, headers: { Accept: 'text/html' } })
  assert.match(explicitXml.headers.get('content-type'), /application\/rss\+xml/)
  assert.match(await explicitXml.text(), /<rss version="2.0">/)
  const explicitHtml = await call(url(subscription.token) + '&format=html', { user: null })
  assert.match(explicitHtml.headers.get('content-type'), /text\/html/)
  await call(path + '?format=html', { user: null, expected: 401 })
  for (const asset of ['/rss-reader.css', '/rss-reader.js']) await call(asset, { user: null })


  await call(`/api/rss-subscriptions/${subscription.id}`, { method: 'PUT', body: { ...config, feedDays: 2, compareDays: 2 } })
  const changed = await (await call(url(subscription.token), { user: null })).text()
  assert.equal((changed.match(/<item>/g) || []).length, 2)
  assert.match(changed, /与此前 2 天对比/)
  const rotated = await (await call(`/api/rss-subscriptions/${subscription.id}`, { method: 'POST' })).json()
  assert.notEqual(rotated.token, subscription.token)
  await call(url(subscription.token), { user: null, expected: 401 })
  await call(url(subscription.token) + '&format=html', { user: null, expected: 401 })
  await call(url(rotated.token), { user: null })
  await call(`/api/rss-subscriptions/${subscription.id}`, { method: 'PUT', body: { ...config, active: false } })
  await call(url(rotated.token), { user: null, expected: 401 })
  await call(url(rotated.token) + '&format=html', { user: null, expected: 401 })
  await call(`/api/rss-subscriptions/${subscription.id}`, { method: 'PUT', body: config })
  await call(url(rotated.token), { user: null })
  await call(`/api/rss-subscriptions/${subscription.id}`, { method: 'DELETE' })
  await call(url(rotated.token), { user: null, expected: 401 })

  // The database itself rejects subscriptions for another user's baby.
  await assert.rejects(() => client.execute({
    sql: 'INSERT INTO "RssSubscription" (id,userId,babyId,name,tokenHash,updatedAt) VALUES (?,?,?,?,?,?)',
    args: [id(), users[0].id, babies[1].id, 'invalid', hash('invalid'), new Date().toISOString()],
  }))
  const cascade = await create()
  await call(`/api/babies/${babies[0].id}`, { method: 'DELETE' })
  await call(`/api/rss/feeding/${cascade.id}?token=${cascade.token}`, { user: null, expected: 401 })
  const remaining = await client.execute('SELECT * FROM "RssSubscription"')
  assert.equal(remaining.rows.length, 0)
  console.log(`RSS integration passed: ${checks} HTTP checks, repeated migrations, database ownership and cascading deletion.`)
} catch (error) {
  console.error(error)
  if (serverLog) console.error(serverLog)
  process.exitCode = 1
} finally {
  if (server && server.exitCode === null) {
    server.kill('SIGTERM')
    await new Promise(resolve => server.once('exit', resolve))
  }
  client.close()
  await rm(directory, { recursive: true, force: true })
}
