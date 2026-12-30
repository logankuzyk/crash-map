// What a Location's details say: its count, the hidden Parking crashes and whether to draw a graph.
import words from '@words'

import { countByMonth } from './count'
import type { Crashes } from './crashes'
import { activeFilterCount, type FilterState } from './filters'
import type { MunicipalityRank } from './municipality-rank'
import type { Standout } from './names'
import { fill } from './words-shape'

const { details } = words.map
const number = new Intl.NumberFormat('en-CA')

/** With fewer Crashes than this, saying the years is shorter than drawing them. */
export const ENOUGH_FOR_GRAPH = 5

export interface LocationCount {
  /** Undefined under ENOUGH_FOR_GRAPH Crashes, whatever the Year filter. */
  graph?: ReturnType<typeof countByMonth>
  hidden?: { action: string; line: string }
  line: string
  total: number
}

/** "2022", "2022 and 2023", "2023, 2024 and 2025". */
export function yearList(years: readonly number[]): string {
  if (years.length < 2) return years.join('')
  return fill(details.and, {
    last: years.at(-1)!,
    others: years.slice(0, -1).join(details.separator),
  })
}

/**
 * The count line. `inYears`, the years that have Crashes, replaces the Edition's range when given.
 * `years` are the Edition's.
 */
export function locationLine(
  total: number,
  filtered: boolean,
  years: readonly number[],
  inYears: readonly number[] = [],
): string {
  const count = number.format(total)
  if (filtered) {
    const line = fill(total === 1 ? details.filtered_one : details.filtered, { count })
    return inYears.length ? fill(details.filtered_years, { line, years: yearList(inYears) }) : line
  }
  if (inYears.length)
    return fill(total === 1 ? details.one : details.few, { count, years: yearList(inYears) })
  return fill(details.count, { count, first_year: years[0]!, last_year: years.at(-1)! })
}

/** Said only while more Parking crashes are hidden than shown. */
export function hiddenLine(shown: number, hidden: number): LocationCount['hidden'] {
  if (hidden <= shown) return
  const count = number.format(hidden)
  if (hidden === 1) return { action: details.show_one, line: fill(details.hidden_one, { count }) }
  return { action: details.show, line: fill(shown ? details.more : details.hidden, { count }) }
}

export function locationDetails(
  crashes: Crashes,
  location: number,
  years: readonly number[],
  filters: FilterState,
): LocationCount {
  const counts = countByMonth(crashes, years, [location], filters)
  const chosen = (i: number) => !filters.years.length || filters.years.includes(years[i]!)
  const sum = (byYear: Uint32Array) => byYear.reduce((sum, n, i) => (chosen(i) ? sum + n : sum), 0)
  const total = sum(counts.byYear)
  const few = counts.byYear.reduce((sum, n) => sum + n, 0) < ENOUGH_FOR_GRAPH
  const hidden = filters.includeParking
    ? 0
    : sum(countByMonth(crashes, years, [location], { ...filters, includeParking: true }).byYear) -
      total
  const inYears = few ? years.filter((year, i) => chosen(i) && counts.byYear[i]) : []
  return {
    graph: few ? undefined : counts,
    hidden: hiddenLine(total, hidden),
    line: locationLine(total, activeFilterCount(filters) > 0, years, inYears),
    total,
  }
}

/** What a screen reader hears when a Location is chosen. */
export function heardLine(
  line: string,
  place?: { municipality: string; name: string },
  ...lines: (string | undefined)[]
): string {
  const count = place ? fill(details.heard, { ...place, line }) : line
  const extra = lines.filter(Boolean).join(' ')
  return extra ? `${count}. ${extra}` : count
}

export function standoutLine([kind, count, total, rest]: Standout, municipality: string): string {
  const { fact, facts, under_one } = words.standout
  const percent = (share: number) =>
    share > 0 && share < 0.005 ? under_one : Math.round(share * 100)
  return fill(fact, {
    count: number.format(count),
    municipality,
    other: percent(rest),
    share: percent(count / total),
    total: number.format(total),
    what: facts[kind],
  })
}

export function municipalityRankLine(
  { place, tied }: MunicipalityRank,
  municipality: string,
  filtered: boolean,
): string {
  const text = words.municipality_rank
  const ordinal = place === 2 ? text.second : place === 3 ? text.third : fill(text.later, { place })
  const rank =
    place === 1
      ? fill(tied ? text.tied_first : text.first, { municipality })
      : fill(tied ? text.tied_nth : text.nth, { municipality, place: ordinal })
  return fill(text.sentence, { rank: filtered ? fill(text.matching, { rank }) : rank })
}
