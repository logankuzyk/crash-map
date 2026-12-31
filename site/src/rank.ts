export interface RankedLocation {
  count: number
  location: number
  rank: number
}

export interface Ranking {
  places: RankedLocation[]
  tied: number
}

const LIMIT = 5

export function rankLocations(locations: Uint32Array, counts: Uint32Array): Ranking {
  const best: Omit<RankedLocation, 'rank'>[] = []
  let cutoff = 1
  let tied = 0
  for (const location of locations) {
    const count = counts[location]!
    if (count < cutoff) continue
    if (best.length === LIMIT && count === cutoff) {
      tied++
      continue
    }
    // Leave Locations with equal counts in Edition order.
    let at = best.length
    while (at > 0 && best[at - 1]!.count < count) at--
    best.splice(at, 0, { count, location })
    if (best.length > LIMIT) {
      const dropped = best.pop()!
      tied = dropped.count === best.at(-1)!.count ? tied + 1 : 0
    }
    if (best.length === LIMIT) cutoff = best.at(-1)!.count
  }
  if (best.length < 2) return { places: [], tied: 0 }
  const places = best.map((place) => ({
    ...place,
    rank: best.findIndex(({ count }) => count === place.count) + 1,
  }))
  return { places, tied }
}
