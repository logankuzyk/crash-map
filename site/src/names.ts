// Reads `names.json.gz`, laid out as docs/site-data.md describes.
import type { Crashes } from './crashes'
import { unpackDataFile } from './data-file'

export type BlockRange = [first: number, last: number, side: 'all' | 'even' | 'odd']

export interface Names {
  block: (BlockRange | null)[]
  kind: ('block' | 'intersection' | 'named')[]
  municipalities: string[]
  municipalityId: number[]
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
  for (const column of [names.kind, names.streetIds, names.block, names.municipalityId]) {
    if (!Array.isArray(column) || column.length !== locations) {
      throw new Error(
        `The names file has ${column?.length ?? 'no'} entries for ${locations} Locations.`,
      )
    }
  }
  return names as Names
}
