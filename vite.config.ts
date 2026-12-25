import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { type Plugin, searchForWorkspaceRoot } from 'vite'
import { defineConfig } from 'vitest/config'

import { backgroundMap, backgroundMapUrl } from './site/background-map.ts'
import { siteDataDir } from './site/data-dir.ts'
import { headers } from './site/headers.ts'
import type { Edition } from './site/src/about.tsx'
import { createPages } from './site/src/pages.tsx'
import { readWords, words, WORDS_FILE } from './site/words-file.ts'

const root = resolve(import.meta.dirname, 'site')
const fixtureDir = resolve(root, 'fixtures/data')

export default defineConfig(({ isPreview, mode }) => {
  // Tests run on the made-up fixture, and preview serves what is already built.
  const dataDir = mode === 'test' ? fixtureDir : siteDataDir()
  if (mode !== 'test' && !isPreview && !existsSync(dataDir)) {
    throw new Error(`No site data in ${dataDir}. Run \`uv run build-site-data\` first.`)
  }

  return {
    // Real pages: an unknown path is a 404, not the front page.
    appType: 'mpa',
    build: {
      // Every asset is a file of its own, never a `data:` URL.
      assetsInlineLimit: 0,
      // MapLibre alone is about 1.2 MB, 340 kB gzipped.
      chunkSizeWarningLimit: 1400,
      emptyOutDir: true,
      outDir: resolve(import.meta.dirname, 'dist'),
      rolldownOptions: {
        input: ['index.html', 'about.html', '404.html'].map((page) => resolve(root, page)),
      },
    },
    define: { 'import.meta.env.BACKGROUND_MAP_URL': JSON.stringify(backgroundMapUrl()) },
    plugins: [
      backgroundMap(),
      headers(backgroundMapUrl()),
      ...(isPreview ? [] : [words(), prerender(dataDir)]),
    ],
    // For the loader: Vite's dev and preview servers send a `.gz` file with
    // `Content-Encoding: gzip`, so `fetch` hands it over already unpacked. Other hosts may not, so
    // check for gzip's first two bytes (1f 8b) before unpacking.
    resolve: {
      alias: { '@': resolve(root, 'src'), '@data': dataDir, '@words': WORDS_FILE },
    },
    root,
    server: {
      fs: { allow: [searchForWorkspaceRoot(import.meta.dirname), dataDir] },
    },
    test: {
      // `npm run test:data` checks the real files, so only it runs those tests.
      // It prints the recount time, which Vitest would otherwise keep to itself.
      ...(mode === 'data' && { include: ['site/**/*.data-test.ts'], silent: false }),
      root: import.meta.dirname,
    },
  }
})

/** Puts each page's words and head tags into its HTML file. */
function prerender(dataDir: string): Plugin {
  const edition = JSON.parse(readFileSync(resolve(dataDir, 'edition.json'), 'utf8')) as Edition
  return {
    name: 'prerender',
    transformIndexHtml(html, { path }) {
      const page = createPages(edition, readWords())[path]
      if (!page) return
      return {
        html: html.replace('<!--page-->', () => renderToStaticMarkup(page.body)),
        tags: [
          { children: renderToStaticMarkup(page.title), injectTo: 'head', tag: 'title' },
          {
            attrs: { content: page.description, name: 'description' },
            injectTo: 'head',
            tag: 'meta',
          },
        ],
      }
    },
  }
}
