import { expect, test } from 'vitest'

import { CRASH_TYPES, DEFAULT_FILTERS, type FilterState, INVOLVED, TIMES } from './filters'
import { readView, writeView } from './links'

const years = [2023, 2024]
const crashes = {
  latitudes: Int32Array.of(49_281_347, 49_281_348),
  longitudes: Int32Array.of(-123_099_687, -123_099_687),
}

test('the Default view has an empty query', () => {
  expect(writeView({ filters: DEFAULT_FILTERS })).toBe('')
  expect(readView('', years, crashes)).toEqual({ filters: DEFAULT_FILTERS })
})

const choices = [
  { casualtyOnly: true },
  { includeParking: true },
  { involved: INVOLVED.map(({ id }) => id) },
  { times: TIMES.map(({ id }) => id) },
  { types: CRASH_TYPES.map(({ id }) => id) },
  { years },
] satisfies Partial<FilterState>[]

test.each([...choices, Object.assign({}, ...choices)])('keeps the chosen filters %j', (chosen) => {
  const filters = { ...DEFAULT_FILTERS, ...chosen }
  const query = writeView({ filters })
  expect(query).not.toBe('')
  expect(readView(query, years, crashes)).toEqual({ filters })
})

test('writes the same query in any choice order', () => {
  const filters: FilterState = {
    ...DEFAULT_FILTERS,
    involved: ['cyclist', 'animal'],
    times: ['evening', 'morning'],
    types: ['head-on', 'rear-end'],
    years: [2024, 2023],
  }
  expect(writeView({ filters })).toBe(
    writeView({
      filters: {
        ...filters,
        involved: ['animal', 'cyclist'],
        times: ['morning', 'evening'],
        types: ['rear-end', 'head-on'],
        years: [2023, 2024],
      },
    }),
  )
})

test('keeps a readable query through URL and URLSearchParams', () => {
  const filters: FilterState = { ...DEFAULT_FILTERS, involved: ['cyclist'], years }
  const url = new URL('https://example.test/')
  const location = { latitude: 49.281347, longitude: -123.099687 }
  url.search = writeView({
    filters,
    location,
    position: { ...location, zoom: 14.504 },
  })

  expect(url.search).toBe(
    '?year=2023,2024&involved=cyclist&at=49.28135,-123.09969,14.5&place=49.281347,-123.099687',
  )
  expect(url.searchParams.get('at')).toBe('49.28135,-123.09969,14.5')
  expect(readView(url.searchParams.toString(), years, crashes)).toEqual({
    filters,
    location,
    position: { latitude: 49.28135, longitude: -123.09969, zoom: 14.5 },
  })
})

test.each([
  'year=2023,nope',
  'year=2023,2023',
  'time=morning,unknown',
  'type=rear-end,',
  'involved=cyclist&involved=pedestrian',
  'involved=%FF',
  'casualty=0',
  'parking=1&parking=1',
  'at=49,,-1',
  'at=49,-123',
  'at=49,-123,14,1',
  'at=49,-123,Infinity',
  'at=49,-123,24.01',
  'at=49,-123,-0.01',
  'at=90.01,-123,14',
  'at=49,-180.01,14',
  'at=49,-123,0xE',
  'at=49,-123,14&at=50,-123,14',
  'place=49,-181',
  'place=49,NaN',
  'place=49.281347,-123.099687&place=49.281348,-123.099687',
  'utm_source=example',
])('ignores %s while keeping the rest of the link', (invalid) => {
  expect(
    readView(
      `?${invalid}&${invalid.startsWith('parking') ? 'casualty' : 'parking'}=1`,
      years,
      crashes,
    ),
  ).toEqual({
    filters: {
      ...DEFAULT_FILTERS,
      casualtyOnly: invalid.startsWith('parking'),
      includeParking: !invalid.startsWith('parking'),
    },
  })
})

test('drops years missing from the current Edition', () => {
  expect(readView('?year=2021,2024,2025', years, crashes).filters.years).toEqual([2024])
  expect(readView('?year=2021,2022', years, crashes).filters.years).toEqual([])
})

test.each([
  ['49.281348,-123.099687', { latitude: 49.281348, longitude: -123.099687 }],
  ['49.281349,-123.0997', { latitude: 49.281348, longitude: -123.099687 }],
  ['49.282,-123.099687', undefined],
])('reopens a Location from %s', (place, expected) => {
  expect(readView(`?place=${place}`, years, crashes).location).toEqual(expected)
})

test('a Location can be gone from the Edition', () => {
  expect(
    readView('?place=49.281347,-123.099687', years, {
      latitudes: new Int32Array(),
      longitudes: new Int32Array(),
    }).location,
  ).toBeUndefined()
})
