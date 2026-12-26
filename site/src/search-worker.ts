import { years } from '@data/edition.json'

import type { Crashes } from './crashes'
import { loadNames } from './names'
import { createSearch } from './search'
import { type Bounds, buildSearchIndex } from './search-index'
import { results, type Results } from './search-results'

export interface Query {
  id: number
  text: string
  view?: Bounds
}

export type Reply = 'failed' | 'ready' | { id: number; results: Results }

self.onmessage = async ({ data }: MessageEvent<{ crashes: Crashes; url: string }>) => {
  try {
    const names = await loadNames(data.url, data.crashes)
    const search = createSearch(buildSearchIndex(data.crashes, names), years)
    self.onmessage = ({ data: { id, text, view } }: MessageEvent<Query>) => {
      self.postMessage({ id, results: results(search(text, view), names) })
    }
    self.postMessage('ready')
  } catch {
    self.postMessage('failed')
  }
}
