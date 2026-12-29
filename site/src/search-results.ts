import { highlights } from '@data/edition.json'
import words from '@words'

import type { Crashes } from './crashes'
import { CRASH_TYPES, DEFAULT_FILTERS, type FilterState, INVOLVED, TIMES } from './filters'
import { BC } from './map/bounds'
import { locationName, type Names } from './names'
import type { Place, SearchResult, SearchTarget, TypedResult } from './search'
import { fill } from './words-shape'

const { map, search } = words
type Coordinates = { kind: 'coordinates'; latitude: number; longitude: number }

export interface SearchRow {
  filters?: FilterState
  label: string
  line: string
  target?: Coordinates | SearchTarget
  value: string
}

export interface Results {
  note?: string
  rows: SearchRow[]
}

export const suggestions: SearchRow[] = highlights.map(({ filters, id, line, target, title }) => {
  const bounds = target.bounds
  return {
    filters: { ...DEFAULT_FILTERS, ...filters } as FilterState,
    label: title,
    line,
    target: bounds
      ? {
          bounds:
            target.name === 'BC'
              ? BC
              : [bounds[0]! / 1e6, bounds[1]! / 1e6, bounds[2]! / 1e6, bounds[3]! / 1e6],
          kind: 'area',
        }
      : { kind: 'coordinates', latitude: target.latitude!, longitude: target.longitude! },
    value: id,
  }
})

export function targetFor(target: SearchRow['target'], crashes: Crashes): SearchTarget | undefined {
  if (target?.kind !== 'coordinates') return target
  const location = crashes.latitudes.findIndex(
    (lat, i) => lat === target.latitude && crashes.longitudes[i] === target.longitude,
  )
  if (location >= 0) return { kind: 'location', location }
}

function placeRow(place: Place): SearchRow {
  const { kind, municipality } = place
  if (kind === 'municipality' || kind === 'street') {
    const street = kind === 'street' && place.streets[0]
    const label =
      kind === 'municipality'
        ? municipality
        : place.address === 'whole-street'
          ? fill(search.whole_street, { street: place.streets[0] })
          : place.streets[0]
    return {
      label,
      line: street ? municipality + map.separator + search.street : search.municipality,
      target: { bounds: place.bounds, kind: 'area' },
      value: JSON.stringify([kind, municipality, street]),
    }
  }
  return {
    label:
      kind === 'block' && place.address === 'nearest'
        ? fill(search.nearest, { block: place.name })
        : place.name,
    line:
      'alsoStreet' in place && place.alsoStreet
        ? fill(search.also_street, { municipality, street: place.alsoStreet })
        : municipality,
    target: { kind: 'location', location: place.location },
    value: String(place.location),
  }
}

function filterLine(filters: FilterState) {
  const { years } = filters
  function choices<T extends string>(
    group: readonly { id: T; name: string }[],
    chosen: readonly T[],
  ) {
    return group
      .filter(({ id }) => chosen.includes(id))
      .map(({ name }) => name)
      .join(search.either)
  }
  return [
    choices(INVOLVED, filters.involved),
    choices(CRASH_TYPES, filters.types),
    choices(TIMES, filters.times),
    filters.casualtyOnly && words.filters.casualty_only,
    years.length > 2 && years.at(-1)! - years[0]! === years.length - 1
      ? fill(search.range, { first: years[0]!, last: years.at(-1)! })
      : years.join(search.either),
    filters.includeParking && words.filters.include_parking,
  ]
    .filter(Boolean)
    .join(map.separator)
}

function understood(first: TypedResult, names: Names): SearchRow {
  const { filters, ignored, most, place, province, target } = first
  const summary = filterLine(filters)
  const what = most
    ? summary
      ? fill(search.most_filtered, { filters: summary })
      : search.most
    : summary
  const where = place ? placeRow(place) : undefined
  const area = where?.label ?? (province ? search.province : '')
  const details = []
  if (ignored.length) details.push(fill(search.ignoring, { words: ignored.join(' ') }))
  if (where && place?.kind !== 'municipality') details.push(where.line)
  if (most && target?.kind === 'location') {
    const municipality = names.municipalities[names.municipalityId[target.location]!]!
    details.push(
      fill(search.where, { place: municipality, what: locationName(names, target.location) }),
    )
  }
  return {
    filters,
    label: what && area ? fill(search.where, { place: area, what }) : what || area,
    line: details.join(map.separator),
    target,
    value: 'typed',
  }
}

export function results(result: SearchResult, names: Names): Results {
  switch (result.kind) {
    case 'empty':
    case 'no-match':
      return { note: search.no_match, rows: [] }
    case 'matches':
    case 'typed': {
      const rows = result.places.map(placeRow)
      if (result.kind === 'typed') rows.unshift(understood(result.first, names))
      const city = result.requestedMunicipality
      return { note: city && fill(search.outside_city, { city }), rows }
    }
    case 'negative':
      return { note: search.exclusion, rows: [] }
    case 'postal-code':
      return { note: search.postal_code, rows: [] }
  }
}
