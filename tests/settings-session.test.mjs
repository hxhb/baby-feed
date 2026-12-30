import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tryCopyText } from '../components/copy-text.ts'

const settings = readFileSync(new URL('../components/Settings.tsx', import.meta.url), 'utf8')
const auth = readFileSync(new URL('../lib/auth.ts', import.meta.url), 'utf8')

test('profile changes reload the session using the current database name', () => {
  assert.match(auth, /select: \{ name: true, passwordVersion: true, role: true \}/)
  assert.match(auth, /name: userEntry\.name/)
  assert.match(settings, /<NicknameForm\b[^>]*save=\{handleUpdateName\}/)
  assert.match(settings, /await webFamily\.updateProfile\(\{ name \}\)\s+setDisplayName\(data\.name\)\s+window\.location\.reload\(\)/)
})

test('password changes sign out revoked sessions and clear private state', () => {
  assert.match(settings, /setPasswordSuccess\(true\)[^}]+await handleLogout\(\)/)
  assert.match(settings, /response\.status === 401 \|\| response\.status === 409\) \{\s+await handleLogout\(\)/)
  assert.match(settings, /await clearPrivateClientState\(\)\s+await signOut\(/)
  assert.match(settings, /finally \{\s+window\.location\.replace\('\/login'\)/)
})

test('copy prefers the clipboard API and cleans up LAN fallback on success or failure', async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const events = []
  const field = {
    style: {},
    select() { events.push(this.value) },
    remove() { events.push('removed') },
  }
  globalThis.HTMLElement = class {
    closest() { return null }
    focus() { events.push('focused') }
  }
  globalThis.document = {
    activeElement: new HTMLElement(),
    createElement: () => field,
    body: { appendChild() {} },
    execCommand: command => command === 'copy',
  }
  try {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async text => events.push(text) },
    })
    assert.equal(await tryCopyText('modern'), true)
    navigator.clipboard.writeText = async () => { throw new Error('denied') }
    assert.equal(await tryCopyText('denied'), true)
    delete navigator.clipboard
    assert.equal(await tryCopyText('lan'), true)
    document.execCommand = () => false
    assert.equal(await tryCopyText('manual'), false)
    assert.deepEqual(events, [
      'modern',
      'denied', 'removed', 'focused',
      'lan', 'removed', 'focused',
      'manual', 'removed', 'focused',
    ])
  } finally {
    delete globalThis.document
    delete globalThis.HTMLElement
    delete navigator.clipboard
    if (original) Object.defineProperty(navigator, 'clipboard', original)
  }
})
