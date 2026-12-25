import { type Crashes } from './crashes'
import { CRASH_TYPES, type FilterState, INVOLVED, TIMES } from './filters'

interface Coordinates {
  latitude: number
  longitude: number
}

export interface View {
  filters: FilterState
  location?: Coordinates
  /** After “Use my location”, leave this out until the visitor moves the map themselves. */
  position?: Coordinates & { zoom: number }
}

type LocationCoordinates = Pick<Crashes, 'latitudes' | 'longitudes'>

/** Writes a query that can be assigned to URL.search with its commas intact. */
export function writeView({ filters, location, position }: View): string {
  const fields: [string, readonly (number | string)[]][] = [
    ['year', [...new Set(filters.years)].sort((a, b) => a - b)],
    ['time', TIMES.filter(({ id }) => filters.times.includes(id)).map(({ id }) => id)],
    ['involved', INVOLVED.filter(({ id }) => filters.involved.includes(id)).map(({ id }) => id)],
    ['type', CRASH_TYPES.filter(({ id }) => filters.types.includes(id)).map(({ id }) => id)],
    ['casualty', filters.casualtyOnly ? [1] : []],
    ['parking', filters.includeParking ? [1] : []],
    [
      'at',
      position
        ? [round(position.latitude, 5), round(position.longitude, 5), round(position.zoom, 2)]
        : [],
    ],
    ['place', location ? [round(location.latitude, 6), round(location.longitude, 6)] : []],
  ]
  const query = fields
    .filter(([, values]) => values.length)
    .map(([name, values]) => `${name}=${values.join(',')}`)
    .join('&')
  return query ? `?${query}` : ''
}

/** Each unreadable parameter falls back independently to its default. */
export function readView(
  query: string,
  years: readonly number[],
  crashes: LocationCoordinates,
): View {
  const params = new URLSearchParams(query)
  const chosenYears = readList(params, 'year')
  const at = readOne(params, 'at')?.split(',') ?? []
  const center = readCoordinates(at.slice(0, 2))
  const zoom = readNumber(at[2] ?? '', 0, 24)
  const place = readCoordinates(readOne(params, 'place')?.split(',') ?? [])
  const location = place && findLocation(place, crashes)
  return {
    filters: {
      casualtyOnly: readOne(params, 'casualty') === '1',
      includeParking: readOne(params, 'parking') === '1',
      involved: readChoices(params, 'involved', INVOLVED),
      times: readChoices(params, 'time', TIMES),
      types: readChoices(params, 'type', CRASH_TYPES),
      years: chosenYears.every((year) => /^\d{4}$/.test(year))
        ? chosenYears
            .map(Number)
            .filter((year) => years.includes(year))
            .sort((a, b) => a - b)
        : [],
    },
    ...(location && { location }),
    ...(at.length === 3 && center && zoom !== undefined && { position: { ...center, zoom } }),
  }
}

function round(value: number, places: number): number {
  return Number(value.toFixed(places))
}

function readOne(params: URLSearchParams, name: string): string | undefined {
  const values = params.getAll(name)
  return values.length === 1 ? values[0] : undefined
}

function readList(params: URLSearchParams, name: string): string[] {
  const values = readOne(params, name)?.split(',') ?? []
  return new Set(values).size === values.length ? values : []
}

function readChoices<Id extends string>(
  params: URLSearchParams,
  name: string,
  choices: readonly { id: Id }[],
): Id[] {
  const values = readList(params, name)
  const selected = choices.map(({ id }) => id).filter((id) => values.includes(id))
  return selected.length === values.length ? selected : []
}

function readNumber(value: string, min: number, max: number): number | undefined {
  if (!/^-?\d+(\.\d+)?$/.test(value)) return undefined
  const number = Number(value)
  return number >= min && number <= max ? number : undefined
}

function readCoordinates(values: string[]): Coordinates | undefined {
  if (values.length !== 2) return undefined
  const latitude = readNumber(values[0]!, -90, 90)
  const longitude = readNumber(values[1]!, -180, 180)
  return latitude === undefined || longitude === undefined ? undefined : { latitude, longitude }
}

/** Look for the closest Location within 25 metres on a spherical Earth. */
function findLocation(
  { latitude, longitude }: Coordinates,
  { latitudes, longitudes }: LocationCoordinates,
): Coordinates | undefined {
  const radians = Math.PI / 180
  const radius = 25 / 6_371_000
  const latitudeRange = radius / radians
  const maxLatitude = latitude + latitudeRange
  const minLatitude = latitude - latitudeRange
  const latitudeCos = Math.cos(latitude * radians)
  let closest = Math.sin(radius / 2) ** 2
  let found: Coordinates | undefined

  // The crash file is sorted by latitude. Skip Locations already too far north or south.
  let first = 0
  let end = latitudes.length
  while (first < end) {
    const middle = (first + end) >>> 1
    if (latitudes[middle]! / 1e6 < minLatitude) first = middle + 1
    else end = middle
  }

  for (let i = first; i < latitudes.length; i++) {
    const lat = latitudes[i]! / 1e6
    if (lat > maxLatitude) break
    const lon = longitudes[i]! / 1e6
    if (lat === latitude && lon === longitude) return { latitude: lat, longitude: lon }
    // The haversine increases with distance and works across the antimeridian.
    const distance =
      Math.sin(((lat - latitude) * radians) / 2) ** 2 +
      latitudeCos * Math.cos(lat * radians) * Math.sin(((lon - longitude) * radians) / 2) ** 2
    if (distance <= closest) {
      closest = distance
      found = { latitude: lat, longitude: lon }
    }
  }
  return found
}
