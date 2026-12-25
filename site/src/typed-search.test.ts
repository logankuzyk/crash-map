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
