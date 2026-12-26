// Counts the Crashes a filter state leaves at each Location.
import type { Crashes } from './crashes'
import { CRASH_TYPES, type FilterState, INVOLVED, TIMES } from './filters'

export interface Count {
  /** In the file's order of Locations. The next recount overwrites it. */
  perLocation: Uint32Array
  total: number
}

const CASUALTY = 1 << 8
const PARKING = 1 << 14

/**
 * A recount runs on every filter change, so it looks each group's code up in a table made once per
 * change and writes into the same array each time. `years` are the Edition's, in order.
 */
export function createCounter(
  { codes, counts, firstGroup }: Crashes,
  years: readonly number[],
): (filters: FilterState) => Count {
  const perLocation = new Uint32Array(firstGroup.length - 1)
  // 1 for each code the filters keep, 0 for the rest.
  const kept = new Uint8Array(1 << 15)

  return (filters) => {
    fill(kept, filters, years[0]!)
    let total = 0
    let group = 0
    for (let location = 0; location < perLocation.length; location++) {
      const end = firstGroup[location + 1]!
      let crashes = 0
      for (; group < end; group++) crashes += counts[group]! * kept[codes[group]!]!
      perLocation[location] = crashes
      total += crashes
    }
    return { perLocation, total }
  }
}

/**
 * Count a set of Location indices across all Edition years, ignoring the Year filter.
 * Both arrays follow the Edition's year order, with January at index 0 in each month array.
 */
export function countByMonth(
  { codes, counts, firstGroup, months }: Crashes,
  years: readonly number[],
  locations: Iterable<number>,
  filters: FilterState,
): { byMonth: Uint32Array[]; byYear: Uint32Array } {
  const byMonth = years.map(() => new Uint32Array(12))
  const kept = new Uint8Array(1 << 15)
  fill(kept, { ...filters, years: [] }, years[0]!)

  for (const location of locations) {
    const end = firstGroup[location + 1]!
    for (let group = firstGroup[location]!; group < end; group++) {
      const code = codes[group]!
      if (!kept[code]) continue
      const monthsInYear = byMonth[code & 7]!
      const month = months[group]!
      monthsInYear[month] = monthsInYear[month]! + counts[group]!
    }
  }

  const byYear = Uint32Array.from(byMonth, (months) => months.reduce((sum, n) => sum + n, 0))
  return { byMonth, byYear }
}

function fill(kept: Uint8Array, filters: FilterState, firstYear: number): void {
  const times = bits(TIMES, filters.times)
  const types = bits(CRASH_TYPES, filters.types)
  const involved = bits(INVOLVED, filters.involved)
  const years = new Set(filters.years)

  for (let code = 0; code < kept.length; code++) {
    const keep =
      (years.size === 0 || years.has(firstYear + (code & 7))) &&
      (times === 0 || times & (1 << ((code >> 3) & 3))) &&
      (types === 0 || types & (1 << ((code >> 5) & 7))) &&
      // A Crash can have several Involved flags, so these are matched bit by bit.
      (involved === 0 || involved & (code >> 9)) &&
      (!filters.casualtyOnly || code & CASUALTY) &&
      (filters.includeParking || !(code & PARKING))
    kept[code] = keep ? 1 : 0
  }
}

/** One bit for each chosen id, at the id's place in its list. */
function bits<Id extends string>(list: readonly { id: Id }[], chosen: readonly Id[]): number {
  return list.reduce((mask, { id }, i) => (chosen.includes(id) ? mask | (1 << i) : mask), 0)
}
