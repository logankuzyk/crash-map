// The map's filters as data, for the controls, the counting and later the links.
// Each list is in the order the crash file packs its values (see docs/site-data.md).

export const TIMES = [
  { hours: 'midnight–6 am', id: 'overnight', name: 'Overnight' },
  { hours: '6 am–noon', id: 'morning', name: 'Morning' },
  { hours: 'noon–6 pm', id: 'afternoon', name: 'Afternoon' },
  { hours: '6 pm–midnight', id: 'evening', name: 'Evening' },
] as const

export const INVOLVED = [
  { id: 'pedestrian', name: 'Pedestrian' },
  { id: 'cyclist', name: 'Cyclist' },
  { id: 'motorcycle', name: 'Motorcycle' },
  { id: 'heavy-vehicle', name: 'Heavy vehicle' },
  { id: 'animal', name: 'Animal' },
] as const

export const CRASH_TYPES = [
  { id: 'rear-end', name: 'Rear end' },
  {
    id: 'single-vehicle',
    name: 'Single vehicle',
    note: 'Includes most crashes with a pedestrian or cyclist.',
  },
  { id: 'side-impact', name: 'Side impact' },
  { id: 'sideswipe', name: 'Sideswipe' },
  { id: 'head-on', name: 'Head on' },
  { id: 'other', name: 'Other' },
  { id: 'unclear', name: 'Unclear' },
] as const

/** What each control is called. The years to choose from are the Edition's, in `edition.json`. */
export const FILTER_NAMES = {
  casualtyOnly: 'Injury or death only',
  includeParking: 'Include parking lots and parked vehicles',
  involved: 'Involved',
  reset: 'Reset filters',
  times: 'Time of day',
  types: 'Crash type',
  years: 'Year',
} as const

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
  return key(a) === key(b)
}

function key(filters: FilterState): string {
  const { casualtyOnly, includeParking, involved, times, types, years } = filters
  return JSON.stringify([
    casualtyOnly,
    includeParking,
    ...[involved, times, types, years].map((chosen) => [...chosen].sort()),
  ])
}
