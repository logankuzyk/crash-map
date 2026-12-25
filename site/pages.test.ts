import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'

const TAGLINE = 'Explore five years of crashes reported to ICBC, corner by corner.'

let outDir: string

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
  ['index.html', 'BC Crash Map', 'BC Crash Map'],
  ['about.html', 'About BC Crash Map', 'About · BC Crash Map'],
])('%s has its words in the HTML, without JavaScript', async (file, heading, title) => {
  const html = await readFile(join(outDir, file), 'utf8')

  expect(html).toContain(`<h1>${heading}</h1>`)
  expect(html).toContain(`<title>${title}</title>`)
  expect(html).toContain(`<meta content="${TAGLINE}" name="description">`)
})

test('the front page says what the map shows', async () => {
  expect(await readFile(join(outDir, 'index.html'), 'utf8')).toContain(`<p>${TAGLINE}</p>`)
})

test('the About page uses the fixture Edition in the built HTML', async () => {
  const html = await readFile(join(outDir, 'about.html'), 'utf8')

  expect(html).toContain('This edition covers 2024 to 2025, as recorded on January 2, 2026.')
  expect(html).toContain('Of the 21 crashes in the data, 3 (14%) have none')
  expect(html).toContain('<th scope="col">Region</th><th scope="col">On the map</th>')
  expect(html).toContain('<th scope="row">Lower Mainland</th><td>88%</td>')
  expect(html).toContain('<th scope="row">Vancouver Island</th><td>100%</td>')
  expect(html).toContain('<th scope="row">Southern Interior</th><td>67%</td>')
  expect(html).toContain('<th scope="row">North Central</th><td>100%</td>')
  expect(html).not.toContain('2021 may be different')
  expect(html).not.toContain('Cloudflare Web Analytics')
})
