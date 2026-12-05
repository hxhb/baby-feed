#!/usr/bin/env node
/**
 * Regenerate every icon variant from public/icon.svg (single source of truth).
 *
 *   node scripts/generate-icons.mjs
 *
 * Outputs:
 *   public/icons/icon-<size>x<size>.png   purpose:any (rounded, transparent corners)
 *   public/icons/icon-<size>x<size>.svg   same art as scalable variant
 *   public/icons/icon-maskable.png/.svg   full-bleed + 80% safe-zone art
 *   public/apple-icon.png                 180x180, opaque
 *   public/favicon.ico                    16/32/48, uses the BF:MICRO art
 *
 * Pure Node except for "sharp" (already present in node_modules) which rasterises
 * the SVG. The ICO container is packed by hand so no extra binary is required.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = resolve(ROOT, 'public/icon.svg')

const ANY_SIZES = [72, 96, 128, 144, 152, 192, 384, 512]
const FAVICON_SIZES = [16, 32, 48]
const MASKABLE_SAFE_SCALE = 0.8
const APPLE_SAFE_SCALE = 0.84

function block(text, name) {
  const match = text.match(new RegExp(`<!--BF:${name}-->([\\s\\S]*?)<!--/BF:${name}-->`))
  if (!match) throw new Error(`public/icon.svg is missing the BF:${name} block`)
  return match[1].replace(/\n\s*$/, '\n')
}

function buildSvg({ defs, background, art, bleed = false, scale = 1 }) {
  const bg = bleed ? background.replace(/\srx="\d+"/g, '') : background
  const body = scale === 1
    ? art
    : `  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">\n${art}  </g>\n`
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
    defs,
    bg,
    body,
    '</svg>',
    '',
  ].join('\n')
}

function packIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)

  const entries = Buffer.alloc(16 * images.length)
  let offset = header.length + entries.length
  images.forEach((image, index) => {
    const at = index * 16
    const dim = image.size >= 256 ? 0 : image.size
    entries.writeUInt8(dim, at)
    entries.writeUInt8(dim, at + 1)
    entries.writeUInt8(0, at + 2)
    entries.writeUInt8(0, at + 3)
    entries.writeUInt16LE(1, at + 4)
    entries.writeUInt16LE(32, at + 6)
    entries.writeUInt32LE(image.data.length, at + 8)
    entries.writeUInt32LE(offset, at + 12)
    offset += image.data.length
  })

  return Buffer.concat([header, entries, ...images.map((image) => image.data)])
}

async function main() {
  let sharp
  try {
    sharp = (await import('sharp')).default
  } catch {
    throw new Error('This script needs "sharp" (already in node_modules): npm i --no-save sharp')
  }

  const source = await readFile(SOURCE, 'utf8')
  const defs = source.match(/<defs>[\s\S]*?<\/defs>/)?.[0]
  if (!defs) throw new Error('public/icon.svg is missing <defs>')

  const background = block(source, 'BG')
  const art = block(source, 'ART')
  const microArt = block(source, 'MICRO')

  const variants = {
    any: buildSvg({ defs, background, art }),
    maskable: buildSvg({ defs, background, art, bleed: true, scale: MASKABLE_SAFE_SCALE }),
    apple: buildSvg({ defs, background, art, bleed: true, scale: APPLE_SAFE_SCALE }),
    micro: buildSvg({ defs, background, art: microArt }),
  }

  const render = (svg, size) =>
    sharp(Buffer.from(svg), { density: 384 })
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toBuffer()

  await mkdir(resolve(ROOT, 'public/icons'), { recursive: true })
  const written = []

  await writeFile(resolve(ROOT, 'public/icons/icon-maskable.svg'), variants.maskable)
  written.push('public/icons/icon-maskable.svg')
  await writeFile(
    resolve(ROOT, 'public/icons/icon-maskable.png'),
    await render(variants.maskable, 512),
  )
  written.push('public/icons/icon-maskable.png')

  for (const size of ANY_SIZES) {
    await writeFile(resolve(ROOT, `public/icons/icon-${size}x${size}.svg`), variants.any)
    await writeFile(resolve(ROOT, `public/icons/icon-${size}x${size}.png`), await render(variants.any, size))
    written.push(`public/icons/icon-${size}x${size}.svg`, `public/icons/icon-${size}x${size}.png`)
  }

  await writeFile(resolve(ROOT, 'public/apple-icon.png'), await render(variants.apple, 180))
  written.push('public/apple-icon.png')

  const favicons = []
  for (const size of FAVICON_SIZES) {
    favicons.push({ size, data: await render(variants.micro, size) })
  }
  await writeFile(resolve(ROOT, 'public/favicon.ico'), packIco(favicons))
  written.push('public/favicon.ico')

  console.log(`Generated ${written.length} files from public/icon.svg:`)
  for (const file of written) console.log(`  ${file}`)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
