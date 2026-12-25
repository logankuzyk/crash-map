// Rendered into each HTML file at build time, so the words are there without JavaScript.
// vite.config.ts imports this, so keep to relative imports and no CSS.
import type { ReactNode } from 'react'

import { About, type Edition } from './about.tsx'
import type { Words } from './words-shape.ts'

interface Page {
  body: ReactNode
  description: string
  title: string
}

/** Keyed by the HTML file's path under `site/`. */
export function createPages(edition: Edition, words: Words): Record<string, Page> {
  const { about, site } = words
  return {
    '/about.html': {
      body: <About edition={edition} words={words} />,
      description: site.tagline,
      title: about.title,
    },
    '/index.html': {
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
