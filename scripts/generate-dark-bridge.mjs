#!/usr/bin/env node
/**
 * 扫描 app/ components/ lib/ 中实际使用的 Tailwind 颜色类，
 * 生成「暖夜」暗色桥接 CSS，写入 app/globals.css 的 DARK-BRIDGE 区块。
 *
 * 设计原则：
 * - 中性色（stone/gray/slate/zinc/neutral/white）按明度阶映射到 CSS token，含 /alpha；
 * - 深中性实心块（slate-800/900/950、gray-900）视为「深底/遮罩」，暗色下原样保留；
 * - 彩色浅底/浅边（50~300，含 /alpha）混成低亮度暖 tint；
 * - 彩色深色文字（600~900）提亮，500/400 向 light 偏移，保证夜间对比度；
 * - 彩色实心底（400~700）配白字，暗色下原样保留。
 *
 * 用法：node scripts/generate-dark-bridge.mjs [--dry]
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'

const ROOT = process.cwd()
const SCAN_DIRS = ['app', 'components', 'lib']
const TARGET = join(ROOT, 'app/globals.css')
const DRY = process.argv.includes('--dry')

const NEUTRAL = new Set(['stone', 'gray', 'slate', 'zinc', 'neutral'])
const FAMILY = {
  brand: { base: '#f27457', light: '#f9a68f' },
  clay: { base: '#c08552', light: '#dcb18c' },
  sage: { base: '#6b9a7c', light: '#a6c9b3' },
  plum: { base: '#8f6f9d', light: '#c9b0d2' },
  orange: { base: '#f97316', light: '#fdba74' },
  amber: { base: '#f59e0b', light: '#fcd34d' },
  yellow: { base: '#eab308', light: '#fde047' },
  pink: { base: '#ec4899', light: '#f9a8d4' },
  rose: { base: '#f43f5e', light: '#fda4af' },
  red: { base: '#ef4444', light: '#fca5a5' },
  emerald: { base: '#10b981', light: '#6ee7b7' },
  green: { base: '#22c55e', light: '#86efac' },
  teal: { base: '#14b8a6', light: '#5eead4' },
  cyan: { base: '#06b6d4', light: '#67e8f9' },
  sky: { base: '#0ea5e9', light: '#7dd3fc' },
  blue: { base: '#3b82f6', light: '#93c5fd' },
  indigo: { base: '#6366f1', light: '#a5b4fc' },
  violet: { base: '#8b5cf6', light: '#c4b5fd' },
  purple: { base: '#a855f7', light: '#d8b4fe' },
  fuchsia: { base: '#d946ef', light: '#f0abfc' },
  lime: { base: '#84cc16', light: '#bef264' },
}

const DARK_SURFACE = '#241d18'

const NEUTRAL_TOKEN = {
  bg: {
    50: '--surface-muted', 100: '--surface-sunken', 200: '--surface-deep',
    300: '--border-strong', 400: '--border-strong', 500: '--border-strong',
  },
  text: {
    50: '--foreground-subtle', 100: '--foreground-subtle', 200: '--foreground-subtle', 300: '--foreground-subtle',
    400: '--foreground-subtle', 500: '--foreground-muted', 600: '--foreground-soft',
    700: '--foreground-soft', 800: '--foreground', 900: '--foreground', 950: '--foreground',
  },
  border: {
    50: '--border-soft', 100: '--border-soft', 200: '--border-strong', 300: '--border-strong',
    400: '--border-strong', 500: '--border-strong',
  },
  ring: {
    100: '--border-strong', 200: '--border-strong', 300: '--border-strong',
    400: '--border-strong', 500: '--border-strong', 700: '--border-strong',
  },
  divide: { 50: '--border-soft', 100: '--border-soft', 200: '--border-soft', 300: '--border-strong' },
  from: { 50: '--surface-muted', 100: '--surface-sunken', 200: '--surface-deep' },
  to: { 50: '--surface-muted', 100: '--surface-sunken', 200: '--surface-deep' },
  via: { 50: '--surface-muted', 100: '--surface-sunken' },
  fill: { 50: '--surface-muted', 100: '--surface-sunken', 200: '--surface-deep' },
  stroke: { 50: '--border-soft', 100: '--border-soft', 200: '--border-strong', 300: '--border-strong' },
}

const WHITE_TOKEN = {
  bg: '--surface',
  border: '--border-soft',
  ring: '--border-strong',
  divide: '--border-soft',
  from: '--surface-muted',
  to: '--surface',
  via: '--surface-muted',
  fill: '--surface',
  stroke: '--border-strong',
}

const TINT_RATIO = {
  bg: { 50: 0.1, 100: 0.16, 200: 0.22, 300: 0.3 },
  border: { 50: 0.16, 100: 0.26, 200: 0.34, 300: 0.44 },
  ring: { 50: 0.2, 100: 0.3, 200: 0.36, 300: 0.44 },
  divide: { 50: 0.16, 100: 0.26, 200: 0.34, 300: 0.44 },
  from: { 50: 0.1, 100: 0.16, 200: 0.22, 300: 0.3 },
  to: { 50: 0.1, 100: 0.16, 200: 0.22, 300: 0.3 },
  via: { 50: 0.1, 100: 0.16, 200: 0.22 },
  fill: { 50: 0.12, 100: 0.18, 200: 0.24, 300: 0.32 },
  stroke: { 50: 0.16, 100: 0.26, 200: 0.34, 300: 0.44 },
}

/** 彩色文本 300~500 向 light 偏移的比例（暗色下提升对比度） */
const TEXT_MIX = { 300: 0.85, 400: 0.5, 500: 0.6 }
const TEXT_LIGHTEN_MIN = 600
/** 彩色边框/描边 600+ 向 light 偏移，避免暗底上看不见 */
const STROKE_MIX_MIN = 600
const STROKE_MIX = 0.55
/** 中性 bg 达到该深度即视为「深底/遮罩」，暗色下保持原样 */
const NEUTRAL_DARK_MIN = 600

const PROP = {
  bg: 'background-color',
  text: 'color',
  border: 'border-color',
  ring: '--tw-ring-color',
  divide: 'border-color',
  from: '--tw-gradient-from',
  via: '--tw-gradient-via',
  to: '--tw-gradient-to',
  fill: 'fill',
  stroke: 'stroke',
}

const hexToRgb = (hex) => {
  const h = hex.replace('#', '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}
const toHex = (rgb) =>
  '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
const mixHex = (a, b, ratio) => {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  return toHex([ar + (br - ar) * ratio, ag + (bg - ag) * ratio, ab + (bb - ab) * ratio])
}
const withAlpha = (hex, alpha) => {
  const [r, g, b] = hexToRgb(hex)
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')'
}
const tokenWithAlpha = (tokenName, alpha) =>
  'color-mix(in srgb, var(' + tokenName + ') ' + Math.round(alpha * 100) + '%, transparent)'

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walk(full, out)
    else if (['.tsx', '.ts', '.jsx', '.js'].includes(extname(full))) out.push(full)
  }
  return out
}

const TOKEN_RE = /((?:[a-z][a-z0-9-]*:)*)(bg|text|border|ring|divide|from|via|to|fill|stroke)(?:-[xytrbl])?-([a-z]+)(?:-(\d{2,3}))?(?:\/(\d{1,3}))?/g

const files = SCAN_DIRS.flatMap((d) => walk(join(ROOT, d)))
const found = new Map()

for (const file of files) {
  const src = readFileSync(file, 'utf8')
  for (const m of src.matchAll(TOKEN_RE)) {
    const raw = m[0]
    const variant = m[1]
    const util = m[2]
    const family = m[3]
    const shadeRaw = m[4]
    const alphaRaw = m[5]
    if (!family) continue
    const isNeutral = NEUTRAL.has(family)
    const isWhite = family === 'white'
    if (family === 'black') continue
    if (!isNeutral && !isWhite && !FAMILY[family]) continue
    if (!isWhite && shadeRaw === undefined) continue
    if (!found.has(raw)) {
      found.set(raw, {
        raw,
        variant,
        util,
        family,
        shade: shadeRaw ? Number(shadeRaw) : null,
        alpha: alphaRaw ? Number(alphaRaw) / 100 : null,
      })
    }
  }
}

const escapeClass = (cls) => cls.replace(/[:/[\].%()+]/g, (ch) => '\\' + ch)

const BREAKPOINTS = {
  sm: '(min-width: 640px)',
  md: '(min-width: 768px)',
  lg: '(min-width: 1024px)',
  xl: '(min-width: 1280px)',
}

const PSEUDOS = {
  hover: ':hover',
  focus: ':focus',
  'focus-visible': ':focus-visible',
  'focus-within': ':focus-within',
  active: ':active',
  disabled: ':disabled',
  placeholder: '::placeholder',
}

const buildSelector = (token) => {
  const variants = token.variant ? token.variant.split(':').filter(Boolean) : []
  let media = null
  let prefix = ''
  let suffix = ''
  for (const v of variants) {
    if (BREAKPOINTS[v]) media = BREAKPOINTS[v]
    else if (v === 'group-hover') prefix = '.group:hover '
    else if (PSEUDOS[v]) suffix += PSEUDOS[v]
    else return null // unsupported variant — skip rather than applying unconditionally
  }
  const base = prefix + '.' + escapeClass(token.raw) + suffix
  const selector = token.util === 'divide' ? base + ' > :not([hidden]) ~ :not([hidden])' : base
  return { selector, media }
}

const buildRule = (token) => {
  const util = token.util
  const family = token.family
  const shade = token.shade
  const alpha = token.alpha
  const prop = PROP[util]
  if (!prop) return null

  const sel = buildSelector(token)
  if (!sel) return null

  const isWhite = family === 'white'
  const isNeutral = NEUTRAL.has(family)

  if (isWhite) {
    if (util === 'text') return null
    const tokenName = WHITE_TOKEN[util]
    if (!tokenName) return null
    const value = alpha !== null ? tokenWithAlpha(tokenName, alpha) : 'var(' + tokenName + ')'
    return { ...sel, body: prop + ': ' + value + ';' }
  }

  if (isNeutral) {
    if (util === 'bg' && shade !== null && shade >= NEUTRAL_DARK_MIN) return null
    const map = NEUTRAL_TOKEN[util]
    if (!map) return null
    const tokenName = map[shade]
    if (!tokenName) return null
    const value = alpha !== null ? tokenWithAlpha(tokenName, alpha) : 'var(' + tokenName + ')'
    return { ...sel, body: prop + ': ' + value + ';' }
  }

  const fam = FAMILY[family]

  if (util === 'text') {
    if (shade === null) return null
    let value
    if (shade >= TEXT_LIGHTEN_MIN) value = fam.light
    else if (TEXT_MIX[shade] !== undefined) value = mixHex(fam.base, fam.light, TEXT_MIX[shade])
    else return null
    return { ...sel, body: prop + ': ' + (alpha !== null ? withAlpha(value, alpha) : value) + ';' }
  }

  const isStrokeUtil = util === 'border' || util === 'ring' || util === 'divide' || util === 'stroke'

  if (isStrokeUtil && shade !== null) {
    if (shade >= STROKE_MIX_MIN) {
      const value = mixHex(fam.base, fam.light, STROKE_MIX)
      return { ...sel, body: prop + ': ' + (alpha !== null ? withAlpha(value, alpha) : value) + ';' }
    }
    if (shade >= 400) {
      const value = fam.base
      return { ...sel, body: prop + ': ' + (alpha !== null ? withAlpha(value, alpha) : value) + ';' }
    }
  }

  // 实心彩色底/渐变：暗色下保留原色（自带白字对比足够）
  if ((util === 'bg' || util === 'fill' || util === 'from' || util === 'via' || util === 'to') && shade !== null && shade >= 400) {
    if (alpha === null) return null
    return { ...sel, body: prop + ': ' + withAlpha(fam.base, alpha) + ';' }
  }

  const ratioTable = TINT_RATIO[util]
  if (!ratioTable || shade === null) return null
  const ratio = ratioTable[shade]
  if (ratio === undefined) return null
  const mixed = mixHex(DARK_SURFACE, fam.base, ratio)
  const value = alpha !== null ? withAlpha(mixed, alpha) : mixed
  return { ...sel, body: prop + ': ' + value + ';' }
}

const rules = []
const skipped = []
const tokens = [...found.values()].sort((a, b) => a.raw.localeCompare(b.raw))
for (const token of tokens) {
  const rule = buildRule(token)
  if (rule) rules.push(rule)
  else skipped.push(token.raw + '  (' + token.util + ')')
}

const cssBody = rules.map((r) => {
  const line = r.selector + ' { ' + r.body + ' }'
  return r.media ? '@media ' + r.media + ' { ' + line + ' }' : line
}).join('\n')
const css = '@media (prefers-color-scheme: dark) {\n' + cssBody + '\n}'

if (DRY) {
  console.log('tokens: ' + tokens.length + ', rules: ' + rules.length + ', skipped: ' + skipped.length)
  console.log('--- skipped ---')
  console.log(skipped.join('\n'))
} else {
  const file = readFileSync(TARGET, 'utf8')
  const start = '/* DARK-BRIDGE:START */'
  const end = '/* DARK-BRIDGE:END */'
  const s = file.indexOf(start)
  const e = file.indexOf(end)
  if (s === -1 || e === -1) throw new Error('DARK-BRIDGE markers not found in app/globals.css')
  const block = start + '\n' + css + '\n' + end
  writeFileSync(TARGET, file.slice(0, s) + block + file.slice(e + end.length))
  console.log('wrote ' + rules.length + ' rules (' + skipped.length + ' skipped) into app/globals.css')
}

