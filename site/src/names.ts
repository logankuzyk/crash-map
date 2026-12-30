// Reads `names.json.gz`, laid out as docs/site-data.md describes.
import words from '@words'

import type { Crashes } from './crashes'
import { unpackDataFile } from './data-file'
import { fill } from './words-shape'

export type BlockRange = [first: number, last: number, side: 'all' | 'even' | 'odd']

export type Standout = [
  kind: keyof typeof words.standout.facts,
  count: number,
  total: number,
  rest: number,
]

export interface Names {
  block: (BlockRange | null)[]
  kind: ('block' | 'intersection' | 'named')[]
  locationName: (string | null)[]
  municipalities: string[]
  municipalityId: number[]
  omittedStreetIds: (number[] | null)[]
  standout?: Partial<Record<number, Standout>>
  streetAliases: Record<number, string>
  streetIds: number[][]
  streets: string[]
}

export async function loadNames(url: string, crashes: Crashes | Promise<Crashes>): Promise<Names> {
  const [response, loaded] = await Promise.all([fetch(url), crashes])
  if (!response.ok) throw new Error(`Couldn't fetch the names file: ${response.status}.`)
  return readNames(await response.arrayBuffer(), loaded)
}

export async function readNames(file: ArrayBuffer, crashes: Crashes): Promise<Names> {
  const bytes = await unpackDataFile(file, 'names file')
  const names = JSON.parse(new TextDecoder().decode(bytes)) as Partial<Names> | null
  if (!Array.isArray(names?.streets) || !Array.isArray(names.municipalities)) {
    throw new Error('This is not a names file.')
  }
  const locations = crashes.latitudes.length
  for (const column of [
    names.kind,
    names.streetIds,
    names.block,
    names.municipalityId,
    names.locationName,
    names.omittedStreetIds,
  ]) {
    if (!Array.isArray(column) || column.length !== locations) {
      throw new Error(
        `The names file has ${column?.length ?? 'no'} entries for ${locations} Locations.`,
      )
    }
  }
  if (!names.streetAliases || typeof names.streetAliases !== 'object') {
    throw new Error('This names file has no street aliases.')
  }
  return names as Names
}

/** The same Location name in search and Location details. */
export function locationName(names: Names, location: number): string {
  const name = names.locationName[location]
  if (name != null) return name
  const street = names.streets[names.streetIds[location]![0]!]!
  const range = names.block[location]
  if (!range) return street
  const [first, last] = range
  const { block_range, block_single } = words.location_names
  return fill(first === last ? block_single : block_range, { first, last, street })
}
