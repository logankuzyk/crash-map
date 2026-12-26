// Reads words.toml for the builds and tests. Only the plain words reach the browser.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from 'smol-toml'
import type { Plugin } from 'vite'

import { checkWords, type Words } from './src/words-shape.ts'

export const WORDS_FILE = resolve(import.meta.dirname, '../words.toml')

export function readWords(): Words {
  return checkWords(parse(readFileSync(WORDS_FILE, 'utf8')))
}

/** Turns an import of words.toml into its words, and reloads the dev server when they change. */
export function words(): Plugin {
  return {
    configureServer(server) {
      server.watcher.add(WORDS_FILE)
      server.watcher.on('change', (file) => {
        if (file === WORDS_FILE) server.ws.send({ type: 'full-reload' })
      })
    },
    name: 'words',
    transform(_, id) {
      if (id === WORDS_FILE) {
        return { code: `export default ${JSON.stringify(readWords())}`, map: null }
      }
    },
  }
}
