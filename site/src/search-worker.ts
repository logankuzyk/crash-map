import { years } from '@data/edition.json'

import type { Crashes } from './crashes'
import { loadNames, locationName, type Standout } from './names'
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

export interface LocationName extends PlaceName {
  standout?: Standout
}

export type Reply =
  'failed' | 'ready' | { id: number; results: Results } | { ranked: PlaceName[] } | LocationName

self.onmessage = async ({ data }: MessageEvent<{ crashes: Crashes; url: string }>) => {
  try {
    const names = await loadNames(data.url, data.crashes)
    const { crashes } = data
    let search: ReturnType<typeof createSearch> | undefined
    const name = (location: number): PlaceName => ({
      location,
      municipality: names.municipalities[names.municipalityId[location]!]!,
      name: locationName(names, location),
    })
    self.onmessage = ({
      data,
    }: MessageEvent<{ location: number } | { ranked: number[] } | Query>) => {
      if ('location' in data) {
        self.postMessage({ ...name(data.location), standout: names.standout?.[data.location] })
      } else if ('ranked' in data) {
        self.postMessage({ ranked: data.ranked.map(name) })
      } else {
        search ??= createSearch(buildSearchIndex(crashes, names), years)
        self.postMessage({ id: data.id, results: results(search(data.text, data.view), names) })
      }
    }
    self.postMessage('ready')
  } catch {
    self.postMessage('failed')
  }
}
