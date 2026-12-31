// Writes a view to the page's address and reads it back. Never add what someone typed in search
// or their own position: a link must not give either away.
//
// Each part is left out when it is the default, so the Default view's address has no query:
//   year=2023,2024       Years chosen
//   time=morning         Times of day chosen
//   involved=cyclist     Involved chosen
//   type=rear-end        Crash types chosen
//   casualty=1           “Injury or death only” is on
//   parking=1            Parking crashes are included
//   at=49.28,-123.12,14  Latitude, longitude and zoom at the middle of the part of the map the menu
//                        doesn't cover, so it is the same place on any screen
//   turn=-30             Degrees the map is turned from north-up (the compass bearing)
//   tilt=40              Degrees the camera was tilted by hand; without it, tilt follows the zoom
//   flat=1               Flat is chosen
//   place=49.28,-123.12  The open Location's coordinates
import type { Crashes } from './crashes'
import { CRASH_TYPES, type FilterState, INVOLVED, TIMES } from './filters'

export interface Coordinates {
  latitude: number
  longitude: number
}

export interface View {
  filters: FilterState
  flat?: boolean
  /** The open Location. */
  location?: Coordinates
  /** After “Use my location”, leave this out while the map is near the visitor. */
  position?: Coordinates & { zoom: number }
  /** Only with a position, and never on a Flat map. */
  tilt?: number
  turn?: number
}

// A phone on its side can fit BC below zoom 3. The map applies the current screen's limit.
export const ZOOM = { max: 18.5, min: 0 }
export const MAX_TILT = 65

/** A link's map and Location must be in or near BC: this box reaches a few degrees past it. */
const NEAR_BC = { east: -111, north: 62, south: 46, west: -142 }

type LocationCoordinates = Pick<Crashes, 'latitudes' | 'longitudes'>

/** Writes a query that can be assigned to URL.search with its commas intact. */
export function writeView({ filters, flat, location, position, tilt, turn }: View): string {
  const at = position && nearBc(position) ? position : undefined
  const turned = at && !flat && turn ? round(turn, 1) : 0
  const fields: [string, readonly (number | string)[]][] = [
    ['year', [...new Set(filters.years)].sort((a, b) => a - b)],
    ['time', TIMES.filter(({ id }) => filters.times.includes(id)).map(({ id }) => id)],
    ['involved', INVOLVED.filter(({ id }) => filters.involved.includes(id)).map(({ id }) => id)],
    ['type', CRASH_TYPES.filter(({ id }) => filters.types.includes(id)).map(({ id }) => id)],
    ['casualty', filters.casualtyOnly ? [1] : []],
    ['parking', filters.includeParking ? [1] : []],
    ['at', at ? [round(at.latitude, 5), round(at.longitude, 5), round(at.zoom, 2)] : []],
    ['turn', turned ? [turned] : []],
    ['tilt', at && !flat && tilt !== undefined ? [round(tilt, 1)] : []],
    ['flat', flat ? [1] : []],
    ['place', location ? [round(location.latitude, 6), round(location.longitude, 6)] : []],
  ]
  const query = fields
    .filter(([, values]) => values.length)
    .map(([name, values]) => `${name}=${values.join(',')}`)
    .join('&')
  return query ? `?${query}` : ''
}

/** Each unreadable parameter falls back independently to its default. */
export function readView(query: string, years: readonly number[]): View {
  const params = new URLSearchParams(query)
  const chosenYears = readList(params, 'year')
  const at = readOne(params, 'at')?.split(',') ?? []
  const center = readCoordinates(at.slice(0, 2))
  const zoom = readNumber(at[2] ?? '', ZOOM.min, ZOOM.max)
  const position = at.length === 3 && center && zoom !== undefined ? { ...center, zoom } : undefined
  const flat = readOne(params, 'flat') === '1'
  const tilted = position && !flat
  const tilt = tilted ? readNumber(readOne(params, 'tilt') ?? '', 0, MAX_TILT) : undefined
  const turn = tilted ? readNumber(readOne(params, 'turn') ?? '', -180, 180) : undefined
  const location = readCoordinates(readOne(params, 'place')?.split(',') ?? [])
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
    ...(flat && { flat }),
    ...(location && { location }),
    ...(position && { position }),
    ...(tilt !== undefined && { tilt }),
    ...(turn !== undefined && { turn }),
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

function nearBc({ latitude, longitude }: Coordinates): boolean {
  const { east, north, south, west } = NEAR_BC
  return latitude >= south && latitude <= north && longitude >= west && longitude <= east
}

function readCoordinates(values: string[]): Coordinates | undefined {
  if (values.length !== 2) return undefined
  const latitude = readNumber(values[0]!, -90, 90)
  const longitude = readNumber(values[1]!, -180, 180)
  if (latitude === undefined || longitude === undefined) return undefined
  return nearBc({ latitude, longitude }) ? { latitude, longitude } : undefined
}

/** The index of the Location at these coordinates, or of the nearest within 25 metres if ICBC has
 * moved it. */
export function findLocation(
  { latitude, longitude }: Coordinates,
  { latitudes, longitudes }: LocationCoordinates,
): number | undefined {
  // Over a few metres the Earth is flat enough, with degrees of longitude shrunk to match.
  const metresPerDegree = 111_195
  const shrink = Math.cos((latitude * Math.PI) / 180)
  let nearest = 25
  let found: number | undefined
  for (let i = 0; i < latitudes.length; i++) {
    const lat = latitudes[i]! / 1e6
    const lon = longitudes[i]! / 1e6
    const metres = Math.hypot(lat - latitude, (lon - longitude) * shrink) * metresPerDegree
    if (metres < nearest) {
      nearest = metres
      found = i
    }
  }
  return found
}
