import words from '@words'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { build } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'

import { fill } from './src/words-shape'

const { about, site } = words
/** The words as they are written into HTML. */
const escaped = (text: string) => renderToStaticMarkup(text)

let outDir: string

/** A built page, with Vite's apostrophes written as React writes them. */
async function page(file: string) {
  return (await readFile(join(outDir, file), 'utf8')).replaceAll('&#39;', '&#x27;')
}

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'crash-map-site-'))
  await build({
    build: { outDir },
    configFile: resolve(import.meta.dirname, '../vite.config.ts'),
    logLevel: 'warn',
    mode: 'test',
  })
}, 30_000)

afterAll(() => rm(outDir, { force: true, recursive: true }))

test.each([
  ['index.html', site.name, site.name],
  ['about.html', about.heading, about.title],
])('%s has its words in the HTML, without JavaScript', async (file, heading, title) => {
  const html = await page(file)

  expect(html).toContain(`<h1>${escaped(heading)}</h1>`)
  expect(html).toContain(`<title>${escaped(title)}</title>`)
  expect(html).toContain(`<meta content="${escaped(site.tagline)}" name="description">`)
})

test('the front page says what the map shows', async () => {
  expect(await page('index.html')).toContain(`<p>${escaped(site.tagline)}</p>`)
})

test('the About page uses the fixture Edition in the built HTML', async () => {
  const html = await page('about.html')

  const { coverage, no_location } = about.missing
  const counts = { crashes: 21, share: '14%', unlocated: 3 }
  expect(html).toContain(escaped(fill(no_location.text, counts)))
  expect(html).toContain('January 2, 2026')
  expect(html).toContain(
    `<th scope="col">${escaped(coverage.region_column)}</th><th scope="col">${escaped(coverage.share_column)}</th>`,
  )
  expect(html).toContain('<th scope="row">Lower Mainland</th><td>88%</td>')
  expect(html).toContain('<th scope="row">Vancouver Island</th><td>100%</td>')
  expect(html).toContain('<th scope="row">Southern Interior</th><td>67%</td>')
  expect(html).toContain('<th scope="row">North Central</th><td>100%</td>')
  expect(html).not.toContain(escaped(about.reading.pandemic.lead))
  expect(html).not.toContain('Cloudflare Web Analytics')
})
