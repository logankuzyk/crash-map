// Makes the link preview picture from the real map, and the site icon's pictures from icon.svg:
// `npm run link-preview`. It runs the dev server on the site data and uses the installed Chrome.
import { chromium } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createServer } from 'vite'

import type { CrashMap } from '../site/src/map/crash-map.ts'
import { readWords } from '../site/words-file.ts'

const PUBLIC = join(import.meta.dirname, '../site/public')

/** A link like `[OpenStreetMap](https://…)` as the words alone. */
const plain = (text: string) => text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')

/** An .ico holding one PNG, which every browser of the last decade reads. */
function ico(png: Buffer, size: number): Buffer {
  const head = Buffer.alloc(22)
  head.writeUInt16LE(1, 2) // an icon
  head.writeUInt16LE(1, 4) // with one picture
  head.writeUInt8(size % 256, 6)
  head.writeUInt8(size % 256, 7)
  head.writeUInt16LE(1, 10) // colour planes
  head.writeUInt16LE(32, 12) // bits a pixel
  head.writeUInt32LE(png.length, 14)
  head.writeUInt32LE(22, 18) // where the picture starts
  return Buffer.concat([head, png])
}

async function main() {
  const words = readWords()
  const server = await createServer({
    configFile: join(import.meta.dirname, '../vite.config.ts'),
    logLevel: 'warn',
    // Any free port.
    server: { port: 0 },
  })
  await server.listen()
  const browser = await chromium.launch({
    args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
    channel: 'chrome',
  })
  try {
    const page = await browser.newPage({
      colorScheme: 'dark',
      viewport: { height: 630, width: 1200 },
    })
    page.on('pageerror', (error) => console.error(error))
    // Only the map: the page's words, the panel and controls go before it opens, so it fills the picture.
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style')
        style.textContent =
          'body > main, .panel, .attribution, .colour-key, .map-controls, .maplibregl-control-container { display: none !important; }'
        document.head.append(style)
      })
    })
    await page.goto(server.resolvedUrls!.local[0]!)
    // Long enough for every tile and light to draw.
    await page.waitForTimeout(12_000)
    // The names on the water run into the site's own.
    await page.evaluate(() => {
      const { crashMap } = window as unknown as { crashMap: CrashMap }
      crashMap.map.setLayoutProperty('water-names', 'visibility', 'none')
    })
    await page.waitForTimeout(1_000)
    await page.evaluate(
      ({ credit, name }) => {
        const card = document.createElement('div')
        card.innerHTML = `<h1></h1><p></p>`
        card.querySelector('h1')!.textContent = name
        card.querySelector('p')!.textContent = credit
        Object.assign(card.style, {
          background:
            'radial-gradient(ellipse 62% 70% at 0 0, rgb(5 7 10 / 0.95) 35%, rgb(5 7 10 / 0) 100%)',
          inset: '0',
          position: 'fixed',
          zIndex: '10',
        })
        Object.assign(card.querySelector('h1')!.style, {
          color: 'var(--snow)',
          fontFamily: 'var(--font-serif)',
          fontSize: '124px',
          fontWeight: '400',
          left: '60px',
          letterSpacing: '-0.01em',
          lineHeight: '0.9',
          margin: '0',
          position: 'absolute',
          top: '52px',
        })
        Object.assign(card.querySelector('p')!.style, {
          bottom: '14px',
          color: 'rgb(236 239 244 / 0.7)',
          fontFamily: 'var(--font-sans)',
          fontSize: '15px',
          margin: '0',
          position: 'absolute',
          right: '18px',
        })
        document.body.append(card)
      },
      { credit: plain(words.map.attribution), name: words.site.name },
    )
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: join(PUBLIC, 'link-preview.jpg'), quality: 85, type: 'jpeg' })

    const svg = await readFile(join(PUBLIC, 'icon.svg'), 'utf8')
    const draw = async (size: number, square: boolean) => {
      // Phones round the corners of their own icons, so theirs fills the square.
      const art = square ? svg.replace(' rx="7"', '') : svg
      await page.setViewportSize({ height: size, width: size })
      await page.setContent(
        `<style>body { margin: 0 } svg { display: block; width: ${size}px; height: ${size}px }</style>${art}`,
      )
      return page.screenshot({ omitBackground: true })
    }
    await writeFile(join(PUBLIC, 'favicon.ico'), ico(await draw(32, false), 32))
    await writeFile(join(PUBLIC, 'apple-touch-icon.png'), await draw(180, true))
  } finally {
    await browser.close()
    await server.close()
  }
}

if (import.meta.main) await main()
