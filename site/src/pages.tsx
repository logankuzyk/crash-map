// Rendered into each HTML file at build time, so the words are there without JavaScript.
// vite.config.ts imports this, so keep to relative imports and no CSS.
import type { ReactNode } from 'react'

import { About, type Edition } from './about.tsx'

interface Page {
  body: ReactNode
  description: string
  title: string
}

const TAGLINE = 'Explore five years of crashes reported to ICBC, corner by corner.'

/** Keyed by the HTML file's path under `site/`. */
export function createPages(edition: Edition): Record<string, Page> {
  return {
    '/about.html': {
      body: <About edition={edition} tagline={TAGLINE} />,
      description: TAGLINE,
      title: 'About · BC Crash Map',
    },
    '/index.html': {
      body: (
        <main>
          <h1>BC Crash Map</h1>
          <p>{TAGLINE}</p>
        </main>
      ),
      description: TAGLINE,
      title: 'BC Crash Map',
    },
  }
}
