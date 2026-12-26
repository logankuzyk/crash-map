import words from '@words'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { build } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'

import { FIXED_NAMES } from './headers'
import { fill } from './src/words-shape'

const { about, not_found, site } = words
/** The words as they are written into HTML. */
const escaped = (text: string) => renderToStaticMarkup(text)

let outDir: string
let emptyDataDir: string
const MAP_URL = 'https://tiles.example/bc.pmtiles'

/** A built page, with Vite's apostrophes written as React writes them. */
async function page(file: string) {
  return (await readFile(join(outDir, file), 'utf8')).replaceAll('&#39;', '&#x27;')
}

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'crash-map-site-'))
  // As in CI: no background map file anywhere, and its address set for the real host.
  emptyDataDir = await mkdtemp(join(tmpdir(), 'crash-map-data-'))
  const before = { ...process.env }
  Object.assign(process.env, { BACKGROUND_MAP_URL: MAP_URL, CRASH_MAP_DATA: emptyDataDir })
  try {
    await build({
      build: { outDir },
      configFile: resolve(import.meta.dirname, '../vite.config.ts'),
      logLevel: 'warn',
      mode: 'test',
    })
  } finally {
    for (const name of ['BACKGROUND_MAP_URL', 'CRASH_MAP_DATA']) {
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
    }
  }
}, 30_000)

afterAll(async () => {
  await rm(outDir, { force: true, recursive: true })
  await rm(emptyDataDir, { force: true, recursive: true })
})

test.each([
  ['index.html', site.name, site.name],
  ['about.html', about.heading, about.title],
  ['404.html', not_found.title, not_found.title],
])('%s has its words in the HTML, without JavaScript', async (file, heading, title) => {
  const html = await page(file)

  expect(html).not.toContain('data-cf-beacon')
  expect(html).toContain(`<h1>${escaped(heading)}</h1>`)
  expect(html).toContain(`<title>${escaped(title)}</title>`)
  expect(html).toContain(`<meta content="${escaped(site.tagline)}" name="description">`)
})

const SITE = 'https://crashes.logankuzyk.com'

test.each([
  ['index.html', site.name, `${SITE}/`],
  ['about.html', about.title, `${SITE}/about`],
])('%s has the tags link previews read', async (file, title, url) => {
  const html = await page(file)

  expect(html).toContain(`<link href="${url}" rel="canonical">`)
  expect(html).toContain(`<meta content="${escaped(title)}" property="og:title">`)
  expect(html).toContain(`<meta content="${escaped(site.tagline)}" property="og:description">`)
  expect(html).toContain(`<meta content="${url}" property="og:url">`)
  expect(html).toContain(`<meta content="${SITE}/link-preview.jpg" property="og:image">`)
  expect(html).toContain(`<meta content="${escaped(site.preview_alt)}" property="og:image:alt">`)
  expect(html).toContain('<meta content="summary_large_image" name="twitter:card">')
  expect(html).toContain('<link rel="icon" href="/icon.svg" type="image/svg+xml" />')
})

test('the page for a wrong address is kept out of search and previews', async () => {
  const html = await page('404.html')

  expect(html).toContain('<meta content="noindex" name="robots">')
  expect(html).not.toContain('og:')
  expect(html).not.toContain('canonical')
})

test('the icons and the link preview are in the build', async () => {
  const files = await readdir(outDir)

  for (const path of FIXED_NAMES) expect(files).toContain(path.slice(1))
})

test('the front page says what the map shows', async () => {
  expect(await page('index.html')).toContain(`<p>${escaped(site.tagline)}</p>`)
})

test('the About page uses the fixture Edition in the built HTML', async () => {
  const html = await page('about.html')

  expect(html).toContain(`<a href="/">${escaped(site.open_map)}</a>`)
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
  expect(html).toContain('This site counts visits with Cloudflare Web Analytics.')
  expect(html).not.toContain('This site sets no cookies.')
})

test('the map page builds without the background map file, and loads it from its address', async () => {
  const files = await readdir(outDir, { recursive: true })
  const scripts = files.filter((file) => file.endsWith('.js'))
  const code = await Promise.all(scripts.map((file) => readFile(join(outDir, file), 'utf8')))

  expect(files.filter((file) => file.endsWith('.pmtiles'))).toEqual([])
  expect(code.some((text) => text.includes(MAP_URL))).toBe(true)
  expect(await page('index.html')).toMatch(
    /<script type="module" crossorigin src="\/assets\/[^"]+\.js">/,
  )
})

test('the map page keeps UI SDK from adding <style> elements the policy would block', async () => {
  expect(await page('index.html')).toContain('<meta property="csp-nonce" />')
})

test('the page for a wrong address links to the map', async () => {
  const html = await page('404.html')

  expect(html).toContain(escaped(not_found.text))
  expect(html).toContain(`<a href="/">${escaped(site.open_map)}</a>`)
})

test('the build tells the host which headers to send', async () => {
  const rules = await page('_headers')
  const assets = (await readdir(join(outDir, 'assets'))).map((file) => `/assets/${file}`)

  expect(rules).toContain('https://tiles.example ')
  // Every built file, the CSS and the worker included.
  expect(assets.filter((file) => !rules.includes(`\n${file}\n`))).toEqual([])
})

test.each(['about.html', '404.html'])('%s has none of the map’s code', async (file) => {
  const html = await page(file)

  expect(html).not.toContain('<script')
  expect(html).not.toContain('modulepreload')
})

test('only the published map and About count visits, ignoring map movements', async () => {
  const published = join(outDir, 'published')
  const before = process.env.CRASH_MAP_SITE_DATA
  process.env.CRASH_MAP_SITE_DATA = resolve(import.meta.dirname, 'fixtures/data')
  try {
    await build({
      build: { outDir: published },
      configFile: resolve(import.meta.dirname, '../vite.config.ts'),
      logLevel: 'warn',
      mode: 'publish',
    })
  } finally {
    if (before === undefined) delete process.env.CRASH_MAP_SITE_DATA
    else process.env.CRASH_MAP_SITE_DATA = before
  }
  for (const file of ['index.html', 'about.html']) {
    const html = await readFile(join(published, file), 'utf8')
    expect(html).toContain('https://static.cloudflareinsights.com/beacon.min.js')
    expect(html).toContain('data-cf-beacon=')
    expect(html).toContain('&quot;token&quot;:&quot;993ce3579e3b44589fd67f0493ce525f&quot;')
    expect(html).toContain('&quot;spa&quot;:false')
  }
  expect(await readFile(join(published, '404.html'), 'utf8')).not.toContain('data-cf-beacon')
}, 30_000)
