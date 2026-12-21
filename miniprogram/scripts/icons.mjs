import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRequire } from 'node:module'

const root = createRequire(new URL('../../package.json', import.meta.url))
const { House, Clock3, ChartNoAxesColumn, UsersRound, Settings } = root('lucide-react')
const sharp = root('sharp')
const lucide = root('lucide-react')
const directory = fileURLToPath(new URL('../src/assets/', import.meta.url))
const theme = await readFile(new URL('../../lib/ui/theme.css', import.meta.url), 'utf8')
const colors = Object.fromEntries([...theme.split('@media')[0].matchAll(/--([\w-]+):\s*(#[0-9a-f]+);/gi)].map(([, name, color]) => [name, color]))
const uiColors = {
  Baby: 'brand-icon', Diaper: 'diaper-icon', Droplets: 'milk-icon', Milk: 'formula-icon',
  Moon: 'sleep-icon', Pill: 'supplement-icon', Scale: 'supplement-ink', Thermometer: 'temperature-ink',
  Ruler: 'formula-sage', Utensils: 'diaper-amber', Clock: 'last-milk-icon', ClipboardList: 'brand',
  Mars: 'brand-text', Venus: 'girl-ink', Trash2: 'foreground-muted', Copy: 'foreground-muted',
  UserPlus: 'surface', Pencil: 'foreground-muted', Link2: 'foreground-muted', Check: 'brand-text',
}
await mkdir(`${directory}ui`, { recursive: true })
for (const [name, token] of Object.entries(uiColors)) {
  if (!colors[token]) throw new Error(`Missing icon color: ${token}`)
  const svg = renderToStaticMarkup(createElement(lucide[name === 'Diaper' ? 'Baby' : name], { size: 72, color: colors[token] }))
  await sharp(Buffer.from(svg)).png().toFile(`${directory}ui/${name}.png`)
}
await mkdir(directory, { recursive: true })
await copyFile(new URL('../../public/icons/icon-192x192.png', import.meta.url), `${directory}brand.png`)
const icons = { home: House, time: Clock3, stats: ChartNoAxesColumn, family: UsersRound, settings: Settings }
for (const [name, icon] of Object.entries(icons)) {
  for (const active of [true, false]) {
    const svg = renderToStaticMarkup(createElement(icon, {
      size: 72, strokeWidth: active ? 2.4 : 1.8, color: active ? colors.brand : colors['foreground-muted'],
    }))
    await sharp(Buffer.from(svg)).png().toFile(`${directory}${name}${active ? '-on' : ''}.png`)
  }
}
