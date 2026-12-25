import { expect, test } from 'vitest'

import { type Crashes } from './crashes'
import { DEFAULT_FILTERS } from './filters'
import { createSearch, searchPlaces } from './search'
import { buildSearchIndex } from './search-index'

const crashes: Crashes = {
  codes: Uint16Array.of(0, 3, 0, 0, 0),
  counts: Uint16Array.of(10, 1, 8, 20, 3),
  firstGroup: Uint32Array.of(0, 2, 3, 4, 5),
  latitudes: Int32Array.of(49_000_000, 50_000_000, 50_100_000, 51_000_000),
  longitudes: Int32Array.of(-123_000_000, -122_000_000, -122_000_000, -121_000_000),
  months: new Uint8Array(5),
}
const index = buildSearchIndex(crashes, {
  block: [[2000, 2099, 'all'], [1, 99, 'all'], null, [100, 199, 'all']],
  kind: ['block', 'block', 'intersection', 'block'],
  locationName: [null, null, 'Deer Rd and Main St', null],
  municipalities: ['Vancouver', 'North Vancouver', 'Kelowna'],
  municipalityId: [0, 1, 1, 2],
  omittedStreetIds: [null, null, null, null],
  streetAliases: {},
  streetIds: [[0], [1], [0, 1], [2]],
  streets: ['Main St', 'Deer Rd', '2021 St'],
})
const search = createSearch(index, [2021, 2022, 2023, 2024, 2025])

test('reads multiple filters and a year range without moving the map', () => {
  expect(search('2023 to 2025 fatal bike and pedestrian crashes')).toMatchObject({
    first: {
      filters: {
        ...DEFAULT_FILTERS,
        casualtyOnly: true,
        involved: ['pedestrian', 'cyclist'],
        years: [2023, 2024, 2025],
      },
      ignored: [],
    },
    kind: 'typed',
  })
  expect(search('2023 to 2025')).not.toHaveProperty('first.target')
})

test('uses the full Municipality name and reports words it skipped', () => {
  expect(search('Dangerous cyclist crashes in North Vancouver 2023')).toMatchObject({
    first: {
      filters: { involved: ['cyclist'], years: [2023] },
      ignored: ['Dangerous'],
      place: { kind: 'municipality', municipality: 'North Vancouver' },
      target: { kind: 'area' },
    },
    kind: 'typed',
  })
  expect(search('most crashes in North Vancouver')).toMatchObject({
    first: { target: { kind: 'location', location: 2 } },
  })
  expect(search('most crashes in Vancouver 2024')).toMatchObject({
    first: { target: { kind: 'location', location: 0 } },
  })
  expect(search('most crashes on Main St in North Vancouver')).toMatchObject({
    first: {
      place: { kind: 'street', municipality: 'North Vancouver' },
      target: { kind: 'location', location: 2 },
    },
  })
  expect(search('most crashes')).not.toHaveProperty('first.target')
  expect(search('most cyclist crashes in BC')).not.toHaveProperty('first.target')
})

test('preserves street names that look like filters or years, and civic numbers', () => {
  for (const query of ['Deer Road', '2021 Main St', '2021 St']) {
    expect(search(query)).toEqual(searchPlaces(index, query))
  }
  expect(search('cyclist crashes at Deer Road and Main St 2024')).toMatchObject({
    first: {
      filters: { involved: ['cyclist'], years: [2024] },
      ignored: [],
      place: { kind: 'intersection', location: 2 },
    },
  })
  expect(search('fatal crashes at 2021 Main St 2024')).toMatchObject({
    first: {
      filters: { casualtyOnly: true, years: [2024] },
      ignored: [],
      place: { kind: 'block', location: 0 },
    },
  })
})

test.each([
  ['after 10pm', ['evening']],
  ['6 pm to 6 am', ['overnight', 'evening']],
  ['5:30 a.m. to 6:15 a.m.', ['overnight', 'morning']],
  ['5 a.m. to 7 p.m.', ['overnight', 'morning', 'afternoon', 'evening']],
  ['before noon', ['overnight', 'morning']],
])('rounds %s out to Time of day blocks', (query, times) => {
  expect(search(query)).toMatchObject({ first: { filters: { times }, ignored: [] } })
})

test('keeps negation, entirely unknown text and years outside the Edition distinct', () => {
  expect(search('crashes without trucks in North Vancouver')).toEqual({
    kind: 'negative',
    words: ['without'],
  })
  expect(search('xyzzy sempiternal')).toEqual({
    ignored: ['xyzzy', 'sempiternal'],
    kind: 'no-match',
  })
  expect(search('cyclist crashes in Kelowna 2020')).toMatchObject({
    first: {
      filters: { involved: ['cyclist'], years: [] },
      ignored: ['2020'],
      place: { kind: 'municipality', municipality: 'Kelowna' },
    },
  })
})

// A block or an intersection for each street, all with one Crash group.
const PLACES: [municipality: number, streets: number[]][] = [
  [0, [4]],
  [1, [0, 1]],
  [1, [2, 3]],
  [2, [5]],
  [2, [6]],
  [2, [7]],
  [2, [8]],
  [0, [9]],
  [0, [10]],
  [3, [11]],
  [3, [12]],
  [3, [13]],
  [0, [14]],
  [0, [15]],
  [0, [16]],
]
const named = buildSearchIndex(
  {
    codes: new Uint16Array(PLACES.length),
    counts: Uint16Array.from(PLACES, (_, i) => i + 1),
    firstGroup: Uint32Array.from({ length: PLACES.length + 1 }, (_, i) => i),
    latitudes: Int32Array.from(PLACES, ([municipality], i) => 49_000_000 + municipality * 1e6 + i),
    longitudes: Int32Array.from(PLACES, ([municipality]) => -123_000_000 + municipality * 1e6),
    months: new Uint8Array(PLACES.length),
  },
  {
    block: PLACES.map(([, streets]) => (streets.length === 1 ? [100, 199, 'all'] : null)),
    kind: PLACES.map(([, streets]) => (streets.length === 1 ? 'block' : 'intersection')),
    locationName: PLACES.map(([, streets]) => (streets.length === 1 ? null : 'Crossing')),
    municipalities: ['Kelowna', 'Vancouver', 'Surrey', 'Cranbrook'],
    municipalityId: PLACES.map(([municipality]) => municipality),
    omittedStreetIds: PLACES.map(() => null),
    streetAliases: {},
    streetIds: PLACES.map(([, streets]) => streets),
    streets: [
      'Main St',
      'E Hastings St',
      'Knight St',
      '41st Ave',
      'Bear Creek Rd',
      'No 3 Rd',
      'Morningstar Rd',
      'Walking Stick Lane',
      'Parking Lot',
      'C Ave',
      'Cypress Dr',
      'Trunk Rd',
      'Dangerous Goods Rte',
      'Bald Eagle Cres',
      'Cary Rd',
      'Car-Lin Lane',
      'Side Inlet Rd',
    ],
  },
)
const find = createSearch(named, [2021, 2022, 2023, 2024, 2025])

function placed(query: string) {
  const result = find(query)
  const place = result.kind === 'typed' ? result.first.place : undefined
  const top = result.kind === 'matches' ? result.places[0] : place
  if (!top) return
  return 'location' in top ? top.location : top.municipality
}

test.each([
  ['animal crashes in kelowna', ' overnight', 'Kelowna'],
  ['single vehicle crashes in kelowna', ' 2022 to 2023', 'Kelowna'],
  ['most crashes in vancouver', ' between 3 and 6', 'Vancouver'],
  ['fatal pedestrian crashes at main and hastings', ' 2023 at 6 a.m. to 10 pm', 1],
  ['cyclist crashes in kelowna', ' since 2023 head on injury or death last year', 'Kelowna'],
  ['crashes at knight & 41st', ' at night 2024', 2],
  ['kelowna', ' cyclist crashes single vehicle', 'Kelowna'],
  ['knight st', ' pedestrian crashes', 'Vancouver'],
  ['crashes in kelowna', ' before noon', 'Kelowna'],
])('keeps %s while%s is typed', (start, rest, expected) => {
  const query = start + rest
  for (let end = start.length; end <= query.length; end++) {
    expect(placed(query.slice(0, end)), query.slice(0, end)).toBe(expected)
  }
})

test.each(['cyclist c', 'cyclist cra', 'fatal pe', 'most pedestrian crashes in bc 202'])(
  'reads %s without moving to a Place',
  (query) => {
    expect(find(query)).toMatchObject({ first: { ignored: [] }, kind: 'typed' })
    expect(placed(query)).toBeUndefined()
  },
)

test('still suggests a crossing street after "and" or "at"', () => {
  for (const query of ['knight st and', 'knight st at']) {
    expect(find(query), query).toEqual(searchPlaces(named, query))
  }
  for (const query of ['kelowna at', 'kelowna at ', 'kelowna at n']) {
    expect(placed(query), query).toBe('Kelowna')
  }
})

test('waits for the word after "no", which may be "noon" or "north"', () => {
  expect(find('crashes before no')).not.toHaveProperty('words')
  expect(find('crashes no ')).toMatchObject({ kind: 'negative' })
})

test('keeps a number that is a crossing street or a house number', () => {
  expect(placed('fatal crashes at knight and 41')).toBe(2)
  expect(find('crashes at 1750 bear cr')).not.toMatchObject({ ignored: ['1750'] })
  expect(placed('fatal crashes at 150 bear creek')).toBe(0)
})

test('looks for the Place when only crash words come with it', () => {
  expect(find('crashes at main and hastings')).toMatchObject({
    first: { ignored: [], target: { kind: 'location', location: 1 } },
  })
  expect(placed('crashes at knight & 41st')).toBe(2)
  expect(find('crashes')).toEqual({ kind: 'empty' })
})

test('gives a name Place search cannot find back to the filter reader', () => {
  expect(find('parking lot')).toMatchObject({
    first: { filters: { includeParking: true }, ignored: [] },
  })
  expect(find('parking lot crashes in surrey')).toMatchObject({
    first: { filters: { includeParking: true }, place: { municipality: 'Surrey' } },
  })
})

test.each([
  'bear creek',
  'no 3',
  'number 3',
  'walking stick',
  'morning star',
  'truck rd',
  '150 bear creek',
])('keeps the street typed without its type in %s', (query) => {
  const result = find(query)
  expect(result.kind).toBe('matches')
  const spelled = query === 'morning star' ? 'morningstar' : query
  expect(result).toEqual(searchPlaces(named, spelled))
})

test('reads no filters from a street typed without its type among filters', () => {
  expect(find('fatal crashes on walking stick 2024')).toMatchObject({
    first: { filters: { involved: [], years: [2024] }, place: { streets: ['Walking Stick Lane'] } },
  })
  expect(find('cyclist crashes on morning star')).toMatchObject({
    first: { filters: { times: [] }, place: { streets: ['Morningstar Rd'] } },
  })
})

test('keeps a lone filter word, or one before a town, a filter', () => {
  for (const query of ['bear', 'truck', 'morning']) {
    expect(find(query).kind, query).toBe('typed')
  }
  expect(find('deer kelowna')).toMatchObject({
    first: { filters: { involved: ['animal'] }, place: { municipality: 'Kelowna' } },
  })
})

test.each([
  'night',
  'nights',
  'at night',
  'late night',
  'tonight',
  'at nighttime',
  'late at night',
])('reads %s as Evening and Overnight', (query) => {
  expect(find(query)).toMatchObject({
    first: { filters: { times: ['overnight', 'evening'] }, ignored: [] },
  })
})

test.each([
  ['since 2023', [2023, 2024, 2025]],
  ['from 2023', [2023, 2024, 2025]],
  ['after 2023', [2024, 2025]],
  ['before 2023', [2021, 2022]],
  ['2023-2021', [2021, 2022, 2023]],
  ['from 2022 to 2023', [2022, 2023]],
  ['between 2023 and 2021', [2021, 2022, 2023]],
])('reads %s as years', (query, years) => {
  expect(find(query)).toMatchObject({ first: { filters: { years }, ignored: [] } })
})

test('reports years and times it cannot read, and still reads the rest', () => {
  expect(find('cyclist crashes after 2025')).toMatchObject({
    first: { filters: { involved: ['cyclist'], years: [] }, ignored: ['2025'] },
  })
  for (const year of ['last year', 'this year']) {
    expect(find(`cyclist crashes at main and hastings ${year}`)).toMatchObject({
      first: { ignored: year.split(' '), place: { location: 1 } },
    })
  }
  expect(find('crashes in kelowna between 3 and 6')).toMatchObject({
    first: { filters: { times: [] }, ignored: ['3', '6'], place: { municipality: 'Kelowna' } },
  })
  expect(find('crashes from 3 to 6pm')).toMatchObject({
    first: { filters: { times: ['afternoon'] }, ignored: [] },
  })
})

test.each(['cyclist crashes V5K 1A1', 'V8W fatal', 'crashes V5K', 'fatal v5k 1a'])(
  'answers %s as a postal code',
  (query) => {
    expect(find(query)).toEqual({ kind: 'postal-code' })
  },
)

test('keeps the Place typed beside a postal code', () => {
  expect(placed('cyclist crashes in kelowna V1Y 1A1')).toBe('Kelowna')
})

test.each(['province', 'the province', 'bc'])('reads %s as all of BC', (query) => {
  expect(find(query)).toMatchObject({
    first: { province: true, target: { kind: 'area' } },
    kind: 'typed',
  })
})

test.each([
  ['dangerous crashes in surrey', 'Surrey', 'dangerous'],
  ['most dangerous intersection in surrey', 'Surrey', 'dangerous'],
  ['bad crashes in vancouver', 'Vancouver', 'bad'],
  ['scary crashes in surrey', 'Surrey', 'scary'],
  // A guess at a street inside the Municipality doesn't win either.
  ['scary crashes in kelowna', 'Kelowna', 'scary'],
])('shows the Municipality for %s, and ignores the rest', (query, municipality, word) => {
  expect(find(query)).toMatchObject({
    first: { ignored: [word], place: { kind: 'municipality', municipality } },
  })
})

test('does not jump to another town for a Municipality that is only half typed', () => {
  expect(placed('dangerous crashes in surre')).toBeUndefined()
})

test('still finds a street typed with its type, or a crossing, beside a Municipality', () => {
  expect(find('crashes on cypres dr kelowna')).toMatchObject({
    first: { ignored: [], place: { streets: ['Cypress Dr'] } },
  })
  // Nothing in Kelowna, so Place search offers the closest.
  expect(find('cyclist crashes at main and hastings kelowna')).toMatchObject({
    first: { ignored: [], place: { location: 1 } },
    outsideMunicipality: true,
  })
  expect(find('dangerous surrey')).toEqual(searchPlaces(named, 'dangerous surrey'))
})

test.each(['car', 'cars', 'vehicle', 'vehicles', 'traffic', 'driver', 'drivers'])(
  'reads %s as a crash word',
  (word) => {
    for (const query of [`${word} crashes in surrey`, `fatal ${word} in surrey`]) {
      expect(find(query), query).toMatchObject({
        first: { ignored: [], place: { municipality: 'Surrey' } },
      })
    }
    expect(placed(`kelowna ${word}`)).toBe('Kelowna')
    expect(placed(`kelowna ${word} `)).toBe('Kelowna')
  },
)

test('keeps car words that belong to a filter or a street', () => {
  expect(find('single car')).toMatchObject({ first: { filters: { types: ['single-vehicle'] } } })
  expect(find('heavy vehicle')).toMatchObject({
    first: { filters: { involved: ['heavy-vehicle'] } },
  })
  for (const query of ['car', 'car li', 'car lin', 'car lin lane']) {
    expect(find(query), query).toEqual(searchPlaces(named, query))
  }
  expect(find('cyclist crashes on car lin lane')).toMatchObject({
    first: { ignored: [], place: { streets: ['Car-Lin Lane'] } },
  })
})

test.each(['rear e', 'single v', 'heavy v', 'heavy veh', 'parking l', 'head o', 'one v'])(
  'waits for the rest of %s',
  (query) => {
    expect(find(query)).toEqual({ kind: 'empty' })
  },
)

test('gives Place search a half-typed filter phrase that also starts a name', () => {
  for (const query of ['side i', 'side in']) {
    expect(find(query), query).toEqual(searchPlaces(named, query))
    expect(find(query).kind, query).toBe('matches')
  }
})
