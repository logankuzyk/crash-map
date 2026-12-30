// The map's filters as data, for the controls, the counting and later the links.
// Each list is in the order the crash file packs its values (see docs/site-data.md).
// What they are called is in words.toml.
import words from '@words'

const { filters } = words

export const TIMES = [
  { id: 'overnight', ...filters.time.overnight },
  { id: 'morning', ...filters.time.morning },
  { id: 'afternoon', ...filters.time.afternoon },
  { id: 'evening', ...filters.time.evening },
] as const

export const INVOLVED = [
  { id: 'pedestrian', name: filters.involvement.pedestrian },
  { id: 'cyclist', name: filters.involvement.cyclist },
  { id: 'motorcycle', name: filters.involvement.motorcycle },
  { id: 'heavy-vehicle', name: filters.involvement['heavy-vehicle'] },
  { id: 'animal', name: filters.involvement.animal },
] as const

export const CRASH_TYPES = [
  { id: 'rear-end', name: filters.type['rear-end'] },
  {
    id: 'single-vehicle',
    name: filters.type['single-vehicle'],
    note: filters.type['single-vehicle-note'],
  },
  { id: 'side-impact', name: filters.type['side-impact'] },
  { id: 'sideswipe', name: filters.type.sideswipe },
  { id: 'head-on', name: filters.type['head-on'] },
  { id: 'other', name: filters.type.other },
  { id: 'unclear', name: filters.type.unclear },
] as const

/** What each control is called. The years to choose from are the Edition's, in `edition.json`. */
export const FILTER_NAMES = {
  casualtyOnly: filters.casualty_only,
  includeParking: filters.include_parking,
  involved: filters.involved,
  reset: filters.reset,
  times: filters.times,
  types: filters.types,
  years: filters.years,
}

export type CrashTypeId = (typeof CRASH_TYPES)[number]['id']
export type InvolvedId = (typeof INVOLVED)[number]['id']
export type TimeId = (typeof TIMES)[number]['id']

/** What a visitor has chosen. A filter with nothing chosen counts everything. */
export interface FilterState {
  readonly casualtyOnly: boolean
  readonly includeParking: boolean
  readonly involved: readonly InvolvedId[]
  readonly times: readonly TimeId[]
  readonly types: readonly CrashTypeId[]
  readonly years: readonly number[]
}

/** The default view, and what resetting the filters returns to. */
export const DEFAULT_FILTERS: FilterState = {
  casualtyOnly: false,
  includeParking: false,
  involved: [],
  times: [],
  types: [],
  years: [],
}

/** Whether two states choose the same things, in whatever order they were chosen. */
export function sameFilters(a: FilterState, b: FilterState): boolean {
  return filterKey(a) === filterKey(b)
}

export function filterKey(filters: FilterState): string {
  const { casualtyOnly, includeParking, involved, times, types, years } = filters
  return JSON.stringify([
    casualtyOnly,
    includeParking,
    ...[involved, times, types, years].map((chosen) => [...chosen].sort()),
  ])
}

export function chooseFilter<T>(before: readonly T[], offered: readonly T[]): readonly T[] {
  const added = offered.find((choice) => !before.includes(choice))
  return added === undefined ? offered : [added]
}

export function activeFilterCount(filters: FilterState): number {
  const { casualtyOnly, includeParking, involved, times, types, years } = filters
  return (
    [involved, times, types, years].filter((group) => group.length > 0).length +
    Number(casualtyOnly) +
    Number(includeParking)
  )
}
