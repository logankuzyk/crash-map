import type { Crashes } from './crashes'
import type { Names } from './names'
import { isStreet, nameWords, streetWords } from './search-words'

/** West, south, east and north in degrees. */
export type Bounds = readonly [west: number, south: number, east: number, north: number]
export type Point = readonly [longitude: number, latitude: number]

export interface SearchIndex {
  crashes: Crashes
  intersections: number[]
  locationCounts: Uint32Array
  municipalities: (Extent | undefined)[]
  municipalityWords: string[][]
  namedLocations: number[]
  names: Names
  searchableStreets: boolean[]
  streetNames: [name: string[], alias?: string[], normalized?: string[]][]
  streets: Street[]
  typoWordsByLength: string[][]
  words: Set<string>
}

interface Extent {
  bounds: [number, number, number, number]
  crashes: number
}

export interface Street extends Extent {
  blocks: number[]
  municipalityId: number
  streetId: number
}

// Other names for streets ICBC records under these labels.
const STREET_ALIASES = new Map([
  ['120 St', 'Scott Rd'],
  ['Harvey Ave', 'Hwy 97'],
  ['Patricia Bay Hwy', 'Pat Bay Hwy'],
  ['Trans-Canada Hwy', 'Hwy 1'],
])

export function buildSearchIndex(crashes: Crashes, names: Names): SearchIndex {
  const searchable = names.streets.map(isStreet)
  const streetNames = names.streets.map((name, id): SearchIndex['streetNames'][number] => {
    const alias = STREET_ALIASES.get(name)
    const normalized = names.streetAliases[id]
    return [
      streetWords(nameWords(name)),
      alias ? streetWords(nameWords(alias)) : undefined,
      normalized && normalized !== alias ? streetWords(nameWords(normalized)) : undefined,
    ]
  })
  const municipalityWords = names.municipalities.map(nameWords)
  const words = new Set<string>()
  for (const aliases of streetNames) {
    for (const name of aliases) if (name) for (const word of name) words.add(word)
  }
  for (const name of municipalityWords) for (const word of name) words.add(word)

  const typoWordsByLength: string[][] = []
  for (const word of words) {
    if (/^\p{L}{4,}$/u.test(word)) (typoWordsByLength[word.length] ??= []).push(word)
  }

  const municipalities: SearchIndex['municipalities'] = []
  const streetsByMunicipality: Map<number, Street>[] = names.municipalities.map(() => new Map())
  const streets: Street[] = []
  const intersections: number[] = []
  const namedLocations: number[] = []
  const locationCounts = new Uint32Array(crashes.latitudes.length)
  for (let i = 0; i < crashes.latitudes.length; i++) {
    const longitude = crashes.longitudes[i]! / 1e6
    const latitude = crashes.latitudes[i]! / 1e6
    let count = 0
    for (let group = crashes.firstGroup[i]!; group < crashes.firstGroup[i + 1]!; group++) {
      count += crashes.counts[group]!
    }
    locationCounts[i] = count

    const municipalityId = names.municipalityId[i]!
    const municipality = (municipalities[municipalityId] ??= extent(longitude, latitude))
    extend(municipality, longitude, latitude, count)

    const kind = names.kind[i]!
    if (kind === 'named') {
      namedLocations.push(i)
      continue
    }
    if (kind === 'intersection') intersections.push(i)

    const withinMunicipality = streetsByMunicipality[municipalityId]!
    for (const streetId of names.streetIds[i]!) {
      if (!searchable[streetId] && kind !== 'block') continue
      let street = withinMunicipality.get(streetId)
      if (!street) {
        street = { ...extent(longitude, latitude), blocks: [], municipalityId, streetId }
        withinMunicipality.set(streetId, street)
        streets.push(street)
      }
      extend(street, longitude, latitude, count)
      if (kind === 'block') street.blocks.push(i)
    }
  }
  return {
    crashes,
    intersections,
    locationCounts,
    municipalities,
    municipalityWords,
    namedLocations,
    names,
    searchableStreets: searchable,
    streetNames,
    streets,
    typoWordsByLength,
    words,
  }
}

function extent(longitude: number, latitude: number): Extent {
  return { bounds: [longitude, latitude, longitude, latitude], crashes: 0 }
}

function extend(place: Extent, longitude: number, latitude: number, count: number) {
  const bounds = place.bounds
  bounds[0] = Math.min(bounds[0], longitude)
  bounds[1] = Math.min(bounds[1], latitude)
  bounds[2] = Math.max(bounds[2], longitude)
  bounds[3] = Math.max(bounds[3], latitude)
  place.crashes += count
}
