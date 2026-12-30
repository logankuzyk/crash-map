import words from '@words'

import { CRASH_TYPES, FILTER_NAMES, type FilterState, INVOLVED, TIMES } from './filters'
import { ENOUGH_FOR_GRAPH, yearList } from './location-details'
import { fill } from './words-shape'

const { share, site } = words
const SITE = 'https://crashes.logankuzyk.com/'
const WIDEST = 6
const number = new Intl.NumberFormat('en-CA')

interface ShareView {
  byYear: Uint32Array
  filters: FilterState
  place?: { municipality: string; name: string }
  query: string
  years: readonly number[]
}

function filterNames({ casualtyOnly, includeParking, involved, times, types }: FilterState) {
  return [
    ...INVOLVED.filter(({ id }) => involved.includes(id)).map(({ name }) => name),
    ...CRASH_TYPES.filter(({ id }) => types.includes(id)).map(({ name }) => name),
    ...TIMES.filter(({ id }) => times.includes(id)).map(({ name }) => name),
    ...(casualtyOnly ? [FILTER_NAMES.casualtyOnly] : []),
    ...(includeParking ? [share.parking] : []),
  ]
}

function yearRows(chosen: { count: number; year: number }[]) {
  const max = Math.max(...chosen.map(({ count }) => count))
  return chosen
    .map(({ count, year }) => {
      const squares =
        max <= WIDEST ? count : count && Math.max(1, Math.round((count / max) * WIDEST))
      return [year, '🟦'.repeat(squares), number.format(count)]
        .filter((part) => part !== '')
        .join(' ')
    })
    .join('\n')
}

export function makeShare({ byYear, filters, place, query, years }: ShareView) {
  const chosen = years
    .map((year, i) => ({ count: byYear[i]!, year }))
    .filter(({ year }) => !filters.years.length || filters.years.includes(year))
  const total = chosen.reduce((sum, { count }) => sum + count, 0)
  const few = total < ENOUGH_FOR_GRAPH
  // A quiet Location names the years it has Crashes in, unless it has none at all.
  const quiet = place && few && total > 0
  const listed = quiet
    ? chosen.filter(({ count }) => count).map(({ year }) => year)
    : chosen.map(({ year }) => year)
  const names = filterNames(filters)
  const named = { filters: names.join(', ') }
  // Years are named in the line, so choosing them alone still shares the map.
  const filtered = names.length > 0
  let title = site.name
  if (place) title = fill(share.place, place)
  else if (names.length === 1 && !filters.casualtyOnly && !filters.includeParking)
    title = fill(share.named_filter, { filter: names[0]! })
  else if (names.length) title = fill(share.filters, named)

  const crashes = fill(total === 1 ? share.one : share.many, { count: number.format(total) })
  let line = place ? crashes : fill(filtered ? share.across : share.on_map, { crashes })
  line =
    filters.years.length || quiet
      ? fill(share.in_years, { line, years: yearList(listed) })
      : fill(share.range, { first_year: years[0]!, last_year: years.at(-1)!, line })
  if (place && names.length) line = fill(share.with_filters, { line, ...named })

  const link = SITE + query
  const rows = !few && chosen.length > 1 ? yearRows(chosen) : ''
  const text = [[title, line].join('\n'), rows, link, !place && !filtered ? share.invite : '']
    .filter(Boolean)
    .join('\n\n')
  return { link, text }
}
