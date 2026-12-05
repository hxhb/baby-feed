// Optional real-browser checks; CHROME_BIN can override the local executable.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function verifyRssTimelineInBrowser({ origin, cookie, babyId, date, emptyDate, email, password }) {
  const profile = await mkdtemp(join(tmpdir(), 'baby-feed-timeline-browser-'))
  const executable = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const chrome = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + profile], { stdio: ['ignore', 'ignore', 'pipe'] })
  let socket
  try {
    const port = await new Promise((resolve, reject) => {
      let log = ''
      const timer = setTimeout(() => reject(new Error('Chrome startup timed out')), 15000)
      chrome.once('error', error => { clearTimeout(timer); reject(error) })
      chrome.stderr.on('data', chunk => {
        log += chunk.toString()
        const match = log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)
        if (match) { clearTimeout(timer); resolve(Number(match[1])) }
      })
    })
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }))
    let counter = 0
    const pending = new Map()
    socket.addEventListener('message', event => {
      const result = JSON.parse(event.data)
      if (!result.id) return
      const item = pending.get(result.id)
      if (!item) return
      pending.delete(result.id)
      if (result.error) item.reject(new Error(JSON.stringify(result.error)))
      else item.resolve(result.result)
    })
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++counter
      pending.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
    const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value
    const waitFor = async (expression, message) => {
      for (let attempt = 0; attempt < 150; attempt++) {
        if (await evaluate(expression)) return
        await delay(100)
      }
      throw new Error(message)
    }
    await send('Page.enable')
    await send('Emulation.setTimezoneOverride', { timezoneId: 'America/Los_Angeles' })
    await send('Network.setCookie', { name: 'next-auth.session-token', value: cookie, url: origin, httpOnly: true, sameSite: 'Lax' })
    const path = value => `/timeline?babyId=${encodeURIComponent(babyId)}&date=${value}`
    for (const value of [date, emptyDate]) {
      await send('Page.navigate', { url: origin + path(value) })
      await waitFor(`document.readyState === 'complete' && !!document.querySelector('input[type=date]')`, 'Timeline failed to load')
      await delay(1300) // Allow hydration, API requests and nearest-date effects to finish.
      assert.equal(await evaluate(`document.querySelector('input[type=date]').value`), value)
      assert.equal(await evaluate(`document.body.innerText.includes('WRONG BABY NOTE')`), false)
    }
    await send('Network.clearBrowserCookies')
    await send('Page.navigate', { url: origin + path(date) })
    await waitFor(`location.pathname === '/login' && !!document.querySelector('#email')`, 'Expected login redirect')
    await delay(500)
    const input = (selector, value) => `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(document.querySelector(${JSON.stringify(selector)}),${JSON.stringify(value)});document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new Event('input',{bubbles:true}))`
    await evaluate(input('#email', email))
    await evaluate(input('#password', password))
    await evaluate(`document.querySelector('button[type=submit]').click()`)
    await waitFor(`location.pathname === '/timeline' && new URL(location.href).searchParams.get('date') === ${JSON.stringify(date)} && !!document.querySelector('input[type=date]')`, 'Login did not return to the dated timeline')
    await delay(700)
    assert.equal(await evaluate(`document.querySelector('input[type=date]').value`), date)
    console.log('Browser passed: exact baby/day after hydration, empty day stays pinned, Los Angeles timezone, login returns to the article timeline.')
  } finally {
    socket?.close()
    if (chrome.exitCode === null) {
      chrome.kill('SIGTERM')
      await new Promise(resolve => chrome.once('exit', resolve))
    }
    await rm(profile, { recursive: true, force: true })
  }
}
