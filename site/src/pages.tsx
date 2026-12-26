// Rendered into each HTML file at build time, so the words are there without JavaScript.
// vite.config.ts imports this, so keep to relative imports and no CSS.
import type { ReactNode } from 'react'

import { About, type Edition } from './about.tsx'
import type { Words } from './words-shape.ts'

interface Page {
  /** Where the page is on the site. Without one, it is kept out of search and link previews. */
  address?: string
  body: ReactNode
  description: string
  title: string
}

/** Keyed by the HTML file's path under `site/`. */
export function createPages(edition: Edition, words: Words): Record<string, Page> {
  const { about, not_found, site } = words
  return {
    '/404.html': {
      body: (
        <main className="page">
          <h1>{not_found.title}</h1>
          <p>{not_found.text}</p>
          <p>
            <a href="/">{site.open_map}</a>
          </p>
        </main>
      ),
      description: site.tagline,
      title: not_found.title,
    },
    '/about.html': {
      address: '/about',
      body: <About edition={edition} words={words} />,
      description: site.tagline,
      title: about.title,
    },
    '/index.html': {
      address: '/',
      body: (
        <main>
          <h1>{site.name}</h1>
          <p>{site.tagline}</p>
        </main>
      ),
      description: site.tagline,
      title: site.name,
    },
  }
}
