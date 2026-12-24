// Gera os PNGs do ícone a partir de public/icon.svg (requer Playwright).
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const svg = readFileSync('public/icon.svg', 'utf8')
const square = svg.replace('rx="112" ', '')
const b = await chromium.launch()
for (const [file, size, src] of [
  ['icon-192.png', 192, svg], ['icon-512.png', 512, svg],
  ['icon-maskable-512.png', 512, square], ['apple-touch-icon.png', 180, square],
]) {
  const p = await b.newPage({ viewport: { width: size, height: size } })
  await p.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${src}`)
  await p.screenshot({ path: `public/${file}`, omitBackground: true })
}
await b.close()
