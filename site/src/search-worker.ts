import { years } from '@data/edition.json'

import { createCounter } from './count'
import type { Crashes } from './crashes'
import { type FilterState, sameFilters } from './filters'
import { type MunicipalityRank, rankInMunicipalities } from './municipality-rank'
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

export interface LocationRequest {
  filters: FilterState
  location: number
}

export interface LocationName extends PlaceName {
  standout?: Standout
}

export interface LocationReply extends LocationName {
  filters: FilterState
  municipalityRank?: MunicipalityRank
}

export type Reply =
  'failed' | 'ready' | { id: number; results: Results } | { ranked: PlaceName[] } | LocationReply

self.onmessage = async ({ data }: MessageEvent<{ crashes: Crashes; url: string }>) => {
  try {
    const names = await loadNames(data.url, data.crashes)
    const { crashes } = data
    let count: ReturnType<typeof createCounter> | undefined
    let cached: { filters: FilterState; ranks: ReturnType<typeof rankInMunicipalities> } | undefined
    let search: ReturnType<typeof createSearch> | undefined
    const name = (location: number): PlaceName => ({
      location,
      municipality: names.municipalities[names.municipalityId[location]!]!,
      name: locationName(names, location),
    })
    self.onmessage = ({ data }: MessageEvent<{ ranked: number[] } | LocationRequest | Query>) => {
      if ('location' in data) {
        const { filters, location } = data
        if (!cached || !sameFilters(cached.filters, filters)) {
          count ??= createCounter(crashes, years)
          cached = { filters, ranks: rankInMunicipalities(count(filters).perLocation, names) }
        }
        self.postMessage({
          ...name(location),
          filters,
          municipalityRank: cached.ranks.get(location),
          standout: names.standout?.[location],
        } satisfies LocationReply)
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
