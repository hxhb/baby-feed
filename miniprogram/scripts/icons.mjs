import { copyFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRequire } from 'node:module'

const root = createRequire(new URL('../../package.json', import.meta.url))
const { House, Clock3, ChartNoAxesColumn, UsersRound, Settings } = root('lucide-react')
const sharp = root('sharp')
const directory = fileURLToPath(new URL('../src/assets/', import.meta.url))
await mkdir(directory, { recursive: true })
await copyFile(new URL('../../public/icons/icon-192x192.png', import.meta.url), `${directory}brand.png`)
const icons = { home: House, time: Clock3, stats: ChartNoAxesColumn, family: UsersRound, settings: Settings }
for (const [name, icon] of Object.entries(icons)) {
  for (const active of [true, false]) {
    const svg = renderToStaticMarkup(createElement(icon, {
      size: 72, strokeWidth: active ? 2.4 : 1.8, color: active ? '#f27457' : '#7a6659',
    }))
    await sharp(Buffer.from(svg)).png().toFile(`${directory}${name}${active ? '-on' : ''}.png`)
  }
}
