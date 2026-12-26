import { years } from '@data/edition.json'

import type { Crashes } from './crashes'
import { loadNames, locationName } from './names'
import { createSearch } from './search'
import { type Bounds, buildSearchIndex } from './search-index'
import { results, type Results } from './search-results'

export interface Query {
  id: number
  text: string
  view?: Bounds
}

/** A Location's name and Municipality, for its details. */
export interface PlaceName {
  location: number
  municipality: string
  name: string
}

export type Reply = 'failed' | 'ready' | { id: number; results: Results } | PlaceName

self.onmessage = async ({ data }: MessageEvent<{ crashes: Crashes; url: string }>) => {
  try {
    const names = await loadNames(data.url, data.crashes)
    const search = createSearch(buildSearchIndex(data.crashes, names), years)
    self.onmessage = ({ data }: MessageEvent<{ location: number } | Query>) => {
      if ('location' in data) {
        const { location } = data
        const municipality = names.municipalities[names.municipalityId[location]!]!
        self.postMessage({ location, municipality, name: locationName(names, location) })
      } else {
        self.postMessage({ id: data.id, results: results(search(data.text, data.view), names) })
      }
    }
    self.postMessage('ready')
  } catch {
    self.postMessage('failed')
  }
}
