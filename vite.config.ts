import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { type HtmlTagDescriptor, type Plugin, searchForWorkspaceRoot } from 'vite'
import { defineConfig } from 'vitest/config'

import { readPublishing } from './scripts/publishing.ts'
import { backgroundMap, backgroundMapUrl } from './site/background-map.ts'
import { siteDataDir } from './site/data-dir.ts'
import { headers } from './site/headers.ts'
import { hosted } from './site/preview.ts'
import type { Edition } from './site/src/about.tsx'
import { createPages } from './site/src/pages.tsx'
import { readWords, words, WORDS_FILE } from './site/words-file.ts'

const root = resolve(import.meta.dirname, 'site')
const fixtureDir = resolve(root, 'fixtures/data')

export default defineConfig(({ command, isPreview, mode }) => {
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
      hosted(),
      ...(isPreview
        ? []
        : [words(), prerender(dataDir, command === 'build' && mode === 'publish')]),
    ],
    // For trying a build on a phone, over HTTPS inside your own Tailscale network.
    preview: { allowedHosts: ['.ts.net'] },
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
    worker: { plugins: () => [words()] },
  }
})

/** The picture in site/public that links to the site show. `npm run link-preview` makes it. */
const LINK_PREVIEW = { file: '/link-preview.jpg', height: 630, width: 1200 }

/** Puts each page's words and head tags into its HTML file. */
function prerender(dataDir: string, publish: boolean): Plugin {
  const edition = JSON.parse(readFileSync(resolve(dataDir, 'edition.json'), 'utf8')) as Edition
  return {
    name: 'prerender',
    transformIndexHtml(html, { path }) {
      const words = readWords()
      const page = createPages(edition, words)[path]
      if (!page) return
      const meta = (attrs: Record<string, string>): HtmlTagDescriptor => ({
        attrs,
        injectTo: 'head',
        tag: 'meta',
      })
      const tags: HtmlTagDescriptor[] = [
        { children: renderToStaticMarkup(page.title), injectTo: 'head', tag: 'title' },
        meta({ content: page.description, name: 'description' }),
      ]
      if (page.address === undefined) {
        return { html: fill(html), tags: [...tags, meta({ content: 'noindex', name: 'robots' })] }
      }

      const { analyticsToken, siteUrl } = readPublishing(import.meta.dirname)
      if (publish) {
        // Moving the map changes the address without starting another visit.
        tags.push({
          attrs: {
            'data-cf-beacon': JSON.stringify({ spa: false, token: analyticsToken }),
            src: 'https://static.cloudflareinsights.com/beacon.min.js',
            type: 'module',
          },
          injectTo: 'body',
          tag: 'script',
        })
      }

      // What social sites and chat apps show for a link. They need whole addresses.
      const url = new URL(page.address, siteUrl).href
      const picture = new URL(LINK_PREVIEW.file, siteUrl).href
      return {
        html: fill(html),
        tags: [
          ...tags,
          { attrs: { href: url, rel: 'canonical' }, injectTo: 'head', tag: 'link' },
          meta({ content: 'website', property: 'og:type' }),
          meta({ content: words.site.name, property: 'og:site_name' }),
          meta({ content: page.title, property: 'og:title' }),
          meta({ content: page.description, property: 'og:description' }),
          meta({ content: url, property: 'og:url' }),
          meta({ content: picture, property: 'og:image' }),
          meta({ content: String(LINK_PREVIEW.width), property: 'og:image:width' }),
          meta({ content: String(LINK_PREVIEW.height), property: 'og:image:height' }),
          meta({ content: words.site.preview_alt, property: 'og:image:alt' }),
          meta({ content: 'summary_large_image', name: 'twitter:card' }),
          meta({ content: words.site.preview_alt, name: 'twitter:image:alt' }),
        ],
      }

      function fill(html: string) {
        return html.replace('<!--page-->', () => renderToStaticMarkup(page!.body))
      }
    },
  }
}
