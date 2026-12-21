import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'

const ROOT = new URL('../', import.meta.url)
const SCAN_DIRS = ['app', 'components', 'lib', 'miniprogram/src']
const COMPONENT_EXTENSIONS = new Set(['.tsx', '.ts'])

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'generated' || name.startsWith('.')) continue
    const full = join(dir, name)
    const info = statSync(full)
    if (info.isDirectory()) walk(full, files)
    else if (COMPONENT_EXTENSIONS.has(extname(full))) files.push(full)
  }
  return files
}

test('components do not hardcode theme-sensitive hex colors', () => {
  const offenders = []
  const hardcodedUtility = /(?:text|bg|border)-\[#[0-9a-fA-F]{3,8}\]/

  for (const dir of SCAN_DIRS) {
    for (const file of walk(new URL(`${dir}/`, ROOT).pathname)) {
      const source = readFileSync(file, 'utf8')
      source.split(/\r?\n/).forEach((line, index) => {
        if (hardcodedUtility.test(line)) {
          offenders.push(`${file.replace(ROOT.pathname, '')}:${index + 1}: ${line.trim()}`)
        }
      })
    }
  }

  assert.deepEqual(offenders, [], `Use semantic theme tokens instead of hardcoded hex utility colors:\n${offenders.join('\n')}`)
})

test('dashboard hero and navbar surfaces use theme-aware tokens', () => {
  const globals = readFileSync(new URL('../lib/ui/theme.css', import.meta.url), 'utf8')
  for (const entry of ['app/layout.tsx', 'miniprogram/src/app.tsx']) {
    const source = readFileSync(new URL(`../${entry}`, import.meta.url), 'utf8')
    assert.match(source, /ui\/theme\.css/)
    assert.match(source, /ui\/shared\.css/)
  }
  const dashboard = readFileSync(new URL('../components/Dashboard.tsx', import.meta.url), 'utf8')
  const navbar = readFileSync(new URL('../components/Navbar.tsx', import.meta.url), 'utf8')

  assert.match(globals, /--surface:\s*#ffffff/)
  assert.match(globals, /@media \(prefers-color-scheme: dark\)[\s\S]*--surface:\s*#241d18/)
  assert.match(dashboard, /dashboard-hero/)
  assert.doesNotMatch(dashboard, /from-\[#/)
  assert.match(navbar, /bg-\[color:var\(--surface-glass\)\]/)
  assert.doesNotMatch(navbar, /bg-\[#fffdf9\]/)
})

// Tailwind 无法为「语义色变量 + 透明度」生成规则（例如 bg-surface/95 会静默丢失），
// 会直接导致夜间模式下导航栏/卡片底色消失。透明度一律改用 surface-glass 等显式 token。
test('opacity modifiers are not applied to semantic color tokens', () => {
  const offenders = []
  const semantic = '(?:surface(?:-muted|-sunken|-deep)?|foreground(?:-soft|-muted|-subtle)?|border-(?:soft|strong)|background)'
  const pattern = new RegExp(`\\b(?:bg|text|border|ring|divide|from|via|to)-${semantic}/\\d{1,3}\\b`)

  for (const dir of SCAN_DIRS) {
    for (const file of walk(new URL(`${dir}/`, ROOT).pathname)) {
      const source = readFileSync(file, 'utf8')
      source.split(/\r?\n/).forEach((line, index) => {
        const match = line.match(pattern)
        if (match) offenders.push(`${file.replace(ROOT.pathname, '')}:${index + 1}: ${match[0]}`)
      })
    }
  }

  assert.deepEqual(offenders, [], `Semantic color tokens with opacity modifiers emit no CSS; use a dedicated token:\n${offenders.join('\n')}`)
})

test('no cold slate/gray accents remain outside intentional dark overlays', () => {
  const offenders = []
  const pattern = /\b(?:text|border|ring|divide|from|via|to)-(?:slate|gray|zinc|neutral)-\d{2,3}\b/

  for (const dir of SCAN_DIRS) {
    for (const file of walk(new URL(`${dir}/`, ROOT).pathname)) {
      const source = readFileSync(file, 'utf8')
      source.split(/\r?\n/).forEach((line, index) => {
        const match = line.match(pattern)
        if (match) offenders.push(`${file.replace(ROOT.pathname, '')}:${index + 1}: ${match[0]}`)
      })
    }
  }

  assert.deepEqual(offenders, [], `Use warm theme tokens instead of cold neutrals:\n${offenders.join('\n')}`)
})
