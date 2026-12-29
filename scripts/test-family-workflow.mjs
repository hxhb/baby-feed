import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import bcrypt from 'bcryptjs'
import Database from 'better-sqlite3'
import { getBeijingDayRange, getBeijingDaysAgoStr } from '../lib/beijing-date.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const id = () => `c${randomBytes(12).toString('hex')}`
const account = () => ({ id: id(), email: `${id()}@example.invalid`, password: randomBytes(24).toString('hex') })
const owner = account()
const member = account()
const first = { id: id(), amount: 101, marker: '接种预约甲' }
const second = { id: id(), amount: 202, marker: '接种预约乙' }
let phase = '初始化'

function prepare(work) {
  const files = ['app', 'lib', 'components', 'types', 'public', 'middleware.ts', 'instrumentation.ts',
    'package.json', 'tsconfig.json', 'next.config.mjs', 'tailwind.config.ts', 'postcss.config.mjs', 'prisma/migrations']
  for (const file of files) {
    cpSync(join(root, file), join(work, file), {
      recursive: true,
      filter: path => !/\/(?:\.|config\.local|node_modules)|\.(?:db|sqlite3?|key|pem|p12)(?:$|-)/.test(path),
    })
  }
  symlinkSync(join(root, 'node_modules'), join(work, 'node_modules'), 'dir')
  const source = join(work, 'synthetic.db')
  const env = { DATABASE_URL: `file:${source}`, HOME: work, TMPDIR: work }
  execFileSync(process.execPath, [join(root, 'scripts/migrate.mjs')], { cwd: work, env, stdio: 'pipe' })
  const db = new Database(source, { fileMustExist: true })
  try {
    const time = getBeijingDayRange(getBeijingDaysAgoStr(1)).start.toISOString()
    for (const user of [owner, member]) {
      db.prepare('INSERT INTO User(id,email,name,password,activeBabyId,updatedAt) VALUES (?,?,?,?,?,?)')
        .run(user.id, user.email, '演练成员', bcrypt.hashSync(user.password, 10), first.id, time)
    }
    for (const baby of [first, second]) {
      db.prepare('INSERT INTO Baby(id,name,birthDate,gender,createdBy,updatedAt) VALUES (?,?,?,?,?,?)')
        .run(baby.id, baby === first ? '宝宝甲' : '宝宝乙', '2025-01-01T00:00:00.000Z', 'MALE', owner.id, time)
      for (const user of [owner, member]) {
        const role = user === owner ? 'OWNER' : baby === first ? 'EDITOR' : 'VIEWER'
        db.prepare('INSERT INTO BabyMember(id,babyId,userId,role,updatedAt) VALUES (?,?,?,?,?)')
          .run(id(), baby.id, user.id, role, time)
      }
      db.prepare("INSERT INTO FeedingRecord(id,babyId,type,startTime,formulaAmount,updatedAt) VALUES (?,?,'FORMULA',?,?,?)")
        .run(id(), baby.id, time, baby.amount, time)
      db.prepare('INSERT INTO Memo(id,babyId,title,scheduledAt,updatedAt) VALUES (?,?,?,?,?)')
        .run(id(), baby.id, baby.marker, time, time)
    }
  } finally {
    db.close()
  }
  return env
}

function start(work, env) {
  const server = `
    import { createServer } from 'node:http'
    import next from 'next'
    const hostname = '127.0.0.1'
    const server = createServer()
    await new Promise(resolve => server.listen(0, hostname, resolve))
    const port = server.address().port
    process.env.NEXTAUTH_URL = 'http://' + hostname + ':' + port
    const localFetch = globalThis.fetch
    globalThis.fetch = (input, options) => {
      if (new URL(input.url ?? input).origin !== process.env.NEXTAUTH_URL) throw new Error('offline')
      return localFetch(input, { ...options, redirect: 'manual' })
    }
    const app = next({ dev: true, hostname, port, httpServer: server })
    await app.prepare()
    server.on('request', app.getRequestHandler())
    process.send(port)
  `
  const child = spawn(process.execPath, ['-'], {
    cwd: work, detached: true, stdio: ['pipe', 'ignore', 'ignore', 'ipc'],
    env: {
      ...env, PATH: process.env.PATH, NODE_ENV: 'development', NEXT_TELEMETRY_DISABLED: '1', NEXTAUTH_SECRET: randomBytes(32).toString('hex'),
      REMINDER_ENABLED: 'false', GROWTH_ALERTS_ENABLED: 'false', WECHAT_CONTENT_SECURITY: 'false',
    },
  })
  child.stdin.end(server)
  return child
}

async function login(origin, user) {
  const cookies = new Map()
  async function request(path, options = {}) {
    const cookie = [...cookies].map(pair => pair.join('=')).join('; ')
    const response = await fetch(origin + path, {
      ...options, redirect: 'manual', signal: AbortSignal.timeout(90_000),
      headers: { origin, cookie, ...options.headers },
    })
    for (const value of response.headers.getSetCookie()) {
      const pair = value.split(';')[0]
      cookies.set(pair.split('=')[0], pair.slice(pair.indexOf('=') + 1))
    }
    return response
  }
  const { csrfToken } = await (await request('/api/auth/csrf')).json()
  const result = await request('/api/auth/callback/credentials', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email: user.email, password: user.password, csrfToken, json: 'true' }),
  })
  assert.equal(result.status, 200)
  assert.equal((await (await request('/api/auth/session')).json()).user.id, user.id)
  const session = async (path, expected = 200, data, method = data ? 'PUT' : 'GET') => {
    const response = await request(path, {
      method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
    })
    if (expected === null) return response.status
    if (response.status !== expected) {
      phase += `：${path.split('?')[0]} 返回 ${response.status}，预期 ${expected}`
      throw new Error()
    }
    if (!path.startsWith('/api/')) return response.text()
    assert.match(response.headers.get('cache-control'), /no-store/)
    return response.json()
  }
  session.cookie = cookies.get('next-auth.session-token')
  return session
}

async function checkComposer(work, origin, session, viewer, revoke) {
  const profile = mkdtempSync(join(work, 'chrome-'))
  const chrome = spawn(process.env.CHROME_BIN, [
    '--headless', '--no-first-run', '--disable-background-networking', '--disable-sync', '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
  ], { cwd: work, env: { HOME: profile, TMPDIR: profile, PATH: process.env.PATH }, stdio: 'ignore' })
  let socket
  try {
    assert(chrome.pid)
    const portFile = join(profile, 'DevToolsActivePort')
    for (let attempt = 0; attempt < 100 && !existsSync(portFile); attempt++) await delay(100)
    const port = Number(readFileSync(portFile, 'utf8').split('\n')[0])
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
    assert.equal(new URL(target.webSocketDebuggerUrl).origin, `ws://127.0.0.1:${port}`)
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await once(socket, 'open', { signal: AbortSignal.timeout(10_000) })
    let sequence = 0
    const send = async (method, params) => {
      socket.send(JSON.stringify({ id: ++sequence, method, params }))
      while (true) {
        const [message] = await once(socket, 'message', { signal: AbortSignal.timeout(30_000) })
        const result = JSON.parse(message.data)
        if (result.id !== sequence) continue
        assert(!result.error && !result.result.exceptionDetails)
        return result.result
      }
    }
    const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value
    const wait = async expression => {
      for (let attempt = 0; attempt < 200; attempt++) {
        if (await evaluate(expression)) return
        await delay(100)
      }
      throw new Error()
    }
    const click = async expression => {
      await wait(`!!(${expression})`)
      await evaluate(`(${expression}).click()`)
    }
    const button = name => `document.querySelector('button[aria-label="${name}"]')`
    const formula = `[...document.querySelectorAll('button')].find(button => button.textContent === '奶粉')`
    const amount = `document.querySelector('input[placeholder="例如：60"]')`
    const picker = `document.querySelector('select[aria-label="切换宝宝"]')`
    const open = async () => {
      await click(button('记录'))
      await wait('!!document.querySelector("#record-composer-title")')
    }
    const openFormula = async () => {
      await open()
      await click(formula)
      await wait(`!!${amount}`)
    }
    const switchBaby = async baby => {
      await click(button('返回记录类型'))
      await click(button('关闭记录面板'))
      await wait('!document.querySelector("#record-composer-title")')
      await evaluate(`${picker}.value = '${baby.id}'; ${picker}.dispatchEvent(new Event('change', { bubbles: true }))`)
      await wait(`new URL(location.href).searchParams.get('babyId') === '${baby.id}' && ${picker}?.value === '${baby.id}'`)
    }
    await send('Network.setCookie', { name: 'next-auth.session-token', value: session.cookie, url: origin, httpOnly: true })
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 760, deviceScaleFactor: 1, mobile: true })
    await send('Page.navigate', { url: `${origin}/stats?tab=growth&babyId=${first.id}` })
    await wait(`document.readyState === "complete" && !!${picker}`)
    await delay(500)
    await openFormula()
    await evaluate(`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(${amount}, '135');
      ${amount}.dispatchEvent(new Event('input', { bubbles: true }))`)
    await wait(`${amount}.value === '135'`)
    await switchBaby(second)
    await wait(`document.querySelector('nav[data-mobile-bottom-navigation] a[aria-label="首页"]')?.search === '?babyId=${second.id}'`)
    for (const width of [320, 360, 390, 1280]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 768 })
      await delay(100)
      assert(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 760, deviceScaleFactor: 1, mobile: true })
    if (viewer) {
      await open()
      await wait(`document.body.innerText.includes('当前宝宝仅可查看，无法添加记录。')`)
      await click(button('关闭记录面板'))
      await wait('!document.querySelector("#record-composer-title")')
      await evaluate(`${picker}.value = '${first.id}'; ${picker}.dispatchEvent(new Event('change', { bubbles: true }))`)
      await wait(`${picker}?.value === '${first.id}' && !!document.querySelector('[data-growth-month]')`)
      phase = '已打开页面的撤权清理'
      await revoke()
      await evaluate('window.dispatchEvent(new Event("focus"))')
      await wait(`document.body.innerText.includes('当前无法访问这个宝宝') && !document.querySelector('[data-growth-month]')`)
    } else {
      await openFormula()
      assert.equal(await evaluate(`${amount}.value`), '')
      await switchBaby(first)
      await openFormula()
      assert.equal(await evaluate(`${amount}.value`), '135')
    }
  } finally {
    socket?.close()
    if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
      const exited = once(chrome, 'exit')
      chrome.kill('SIGTERM')
      await exited
    }
  }
}

const api = (resource, baby) => `/api/${resource}?babyId=${baby.id}`
const note = (advice, expectedUpdatedAt) => ({ action: 'note', key: 'full', advice, expectedUpdatedAt })

async function workflow(work, origin) {
  phase = '双账号登录'
  const admin = await login(origin, owner)
  const partner = await login(origin, member)
  phase = '成长与统计选人'
  for (const session of [admin, partner]) {
    for (const baby of [first, second]) {
      const growth = await session(api('growth', baby))
      assert.equal(growth.babyId, baby.id)
      assert.equal(growth.membership.role, session === admin ? 'OWNER' : baby === first ? 'EDITOR' : 'VIEWER')
      const stats = await session(api('stats', baby))
      assert.equal(stats.baby.id, baby.id)
      assert.equal(stats.totalStats.totalFormulaAmount, baby.amount)
      assert.deepEqual(stats.memoRecords.map(row => row.title), [baby.marker])
      assert.deepEqual(growth.agenda.map(row => row.title), [baby.marker])
      const home = await session(`/?babyId=${baby.id}`)
      assert(home.includes(baby.marker) && !home.includes(baby === first ? second.marker : first.marker))
      for (const tab of ['', '&tab=growth']) {
        const html = await session(`/stats?babyId=${baby.id}${tab}`)
        assert(html.includes(`\\"${tab ? 'babyId' : 'initialSelectedBabyId'}\\":\\"${baby.id}\\"`))
        assert(html.includes(baby.marker) && !html.includes(baby === first ? second.marker : first.marker))
      }
    }
  }
  phase = '只读与编辑权限'
  const checkups = api('checkups', first)
  await partner(api('checkups', second), 403, note('只读拒写', null))
  await partner(api('growth', second), 403, { action: 'region', region: '测试' })
  await admin(api('checkups', second), 200, note('乙的医嘱', null))
  phase = '喂养及备忘原始版本与旧客户端兼容'
  for (const [resource, update, legacy] of [
    ['feeding', { formulaAmount: 116 }, { notes: '旧客户端备注' }],
    ['memo', { content: '新增说明' }, { completed: true }],
  ]) {
    const [record] = await admin(api(resource, first))
    const path = api(`${resource}/${record.id}`, first)
    const expectedUpdatedAt = record.updatedAt
    const revised = await partner(path, 200, { ...update, expectedUpdatedAt })
    assert.notEqual(revised.updatedAt, expectedUpdatedAt)
    await admin(path, 409, { ...legacy, expectedUpdatedAt })
    await partner(path, 400, { ...legacy, expectedUpdatedAt: null })
    const compatible = await admin(path, 200, legacy)
    for (const [field, value] of Object.entries({ ...update, ...legacy })) assert.equal(compatible[field], value)
  }
  await partner(checkups, 200, note('甲的初始医嘱', null))
  const [initial] = (await admin(checkups)).notes
  assert.equal(initial.advice, '甲的初始医嘱')
  phase = '并发修改医嘱'
  const statuses = await Promise.all([admin, partner].map((session, index) =>
    session(checkups, null, note(`并发医嘱${index}`, initial.updatedAt))))
  assert.deepEqual([...statuses].sort(), [200, 409])
  const [saved] = (await partner(checkups)).notes
  assert.equal(saved.advice, `并发医嘱${statuses.indexOf(200)}`)
  assert.notEqual(saved.updatedAt, initial.updatedAt)
  assert.equal((await partner(api('checkups', second))).notes[0].advice, '乙的医嘱')
  phase = '撤权后重新访问'
  const revoke = () => admin(`/api/babies/${first.id}/members/${member.id}`, 200, undefined, 'DELETE')
  if (process.env.CHROME_BIN) {
    phase = 'Chromium 记录器草稿与只读限制'
    await checkComposer(work, origin, admin, false)
    await checkComposer(work, origin, partner, true, revoke)
    console.log('双账号 Chromium 记录器、导航、布局与撤权冒烟通过')
  } else await revoke()
  for (const resource of ['growth', 'stats', 'checkups']) await partner(api(resource, first), 404)
  await partner(checkups, 404, note('撤权拒写', saved.updatedAt))
  const home = await partner(`/?babyId=${first.id}`)
  assert(home.includes('无法访问该宝宝') && !home.includes(second.marker))
  for (const tab of ['', '&tab=growth']) {
    const html = await partner(`/stats?babyId=${first.id}${tab}`)
    assert(html.includes('无法访问该宝宝') && !html.includes(first.marker))
  }
  assert.equal((await admin(checkups)).notes[0].advice, saved.advice)
  assert.equal((await partner(api('stats', second))).totalStats.totalFormulaAmount, second.amount)
}

async function main() {
  assert(process.platform === 'linux')
  process.umask(0o077)
  const work = mkdtempSync(join(tmpdir(), 'baby-feed-family-'))
  let child
  try {
    const env = prepare(work)
    phase = '启动隔离 Next'
    child = start(work, env)
    const [port] = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(90_000) }),
      once(child, 'exit').then(() => { throw new Error() }),
    ])
    assert(Number.isInteger(port))
    await workflow(work, `http://127.0.0.1:${port}`)
    console.log('双账号双宝宝 HTTP 验收通过：选人、读写权限、并发 409、撤权和隔离')
  } finally {
    if (child?.pid && child.exitCode === null) {
      const exited = once(child, 'exit')
      process.kill(-child.pid, 'SIGKILL')
      await exited
    }
    rmSync(work, { recursive: true, force: true })
  }
}

try {
  await main()
} catch (error) {
  console.error(`验收失败：${phase}`, error.name, error.stack?.split('\n').find(line => line.includes('test-family-workflow.mjs:'))?.trim() ?? '')
  process.exitCode = 1
}
