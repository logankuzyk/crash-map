import type { Names } from './names'

export interface MunicipalityRank {
  place: number
  tied: boolean
}

export function rankInMunicipalities(
  counts: Uint32Array,
  { municipalities, municipalityId }: Pick<Names, 'municipalities' | 'municipalityId'>,
): Map<number, MunicipalityRank> {
  const locations = municipalities.map((): number[] => [])
  counts.forEach((count, location) => {
    if (count >= 10) locations[municipalityId[location]!]!.push(location)
  })
  const ranks = new Map<number, MunicipalityRank>()
  for (const list of locations) {
    list.sort((a, b) => counts[b]! - counts[a]!)
    for (let start = 0; start < Math.min(10, list.length);) {
      const count = counts[list[start]!]!
      let end = start + 1
      while (end < list.length && counts[list[end]!] === count) end++
      if (end > 10) break
      const rank = { place: start + 1, tied: end > start + 1 }
      for (let i = start; i < end; i++) ranks.set(list[i]!, rank)
      start = end
    }
  }
  return ranks
}
