import { expect, test } from 'vitest'

import { CRASH_TYPES, DEFAULT_FILTERS, type FilterState, INVOLVED, TIMES } from './filters'
import { findLocation, readView, type View, writeView } from './links'

const years = [2023, 2024]
const crashes = {
  latitudes: Int32Array.of(49_281_347, 49_281_348),
  longitudes: Int32Array.of(-123_099_687, -123_099_687),
}

test('the Default view has an empty query', () => {
  expect(writeView({ filters: DEFAULT_FILTERS })).toBe('')
  expect(readView('', years)).toEqual({ filters: DEFAULT_FILTERS })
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
  expect(readView(query, years)).toEqual({ filters })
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
  expect(readView(url.searchParams.toString(), years)).toEqual({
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
    readView(`?${invalid}&${invalid.startsWith('parking') ? 'casualty' : 'parking'}=1`, years),
  ).toEqual({
    filters: {
      ...DEFAULT_FILTERS,
      casualtyOnly: invalid.startsWith('parking'),
      includeParking: !invalid.startsWith('parking'),
    },
  })
})

test('drops years missing from the current Edition', () => {
  expect(readView('?year=2021,2024,2025', years).filters.years).toEqual([2024])
  expect(readView('?year=2021,2022', years).filters.years).toEqual([])
})

const here = { latitude: 49.281347, longitude: -123.099687 }
// Already rounded as a link writes it.
const at = { latitude: 49.28135, longitude: -123.09969, zoom: 14.5 }

test.each<[string, Partial<View>]>([
  ['a map that only moved', { position: at }],
  ['a turned and hand-tilted map', { position: at, tilt: 32.5, turn: -140.2 }],
  ['a map tilted to straight down', { position: at, tilt: 0 }],
  ['a Flat map', { flat: true, position: at }],
  ['Flat with no position', { flat: true }],
  ['an open Location with no position', { location: here }],
  [
    'everything together',
    {
      filters: { ...DEFAULT_FILTERS, casualtyOnly: true, years: [2024] },
      location: here,
      position: at,
      tilt: 55,
      turn: 90,
    },
  ],
])('reopens %s', (_, part) => {
  const view = { filters: DEFAULT_FILTERS, ...part }
  expect(readView(writeView(view), years)).toEqual(view)
})

test('writes the map short and in the same order', () => {
  expect(
    writeView({
      filters: { ...DEFAULT_FILTERS, casualtyOnly: true },
      location: here,
      position: at,
      tilt: 32.46,
      turn: -12.34,
    }),
  ).toBe('?casualty=1&at=49.28135,-123.09969,14.5&turn=-12.3&tilt=32.5&place=49.281347,-123.099687')
})

test('leaves out what a visitor would not notice', () => {
  const filters = DEFAULT_FILTERS
  expect(writeView({ filters, flat: false, position: at, turn: -0.04 })).toBe(
    '?at=49.28135,-123.09969,14.5',
  )
  // A Flat map is always north-up and seen from above.
  expect(writeView({ filters, flat: true, position: at, tilt: 30, turn: 20 })).toBe(
    '?at=49.28135,-123.09969,14.5&flat=1',
  )
  // Without a position there is nothing to turn or tilt.
  expect(writeView({ filters, tilt: 30, turn: 20 })).toBe('')
  expect(readView('?turn=20&tilt=30', years)).toEqual({ filters })
})

test('a map looking far from BC is left out of the link', () => {
  const position = { latitude: 34.05, longitude: -118.24, zoom: 10 }
  expect(writeView({ filters: DEFAULT_FILTERS, position, turn: 20 })).toBe('')
})

test('a link written before turning, tilting and Flat still opens', () => {
  expect(
    readView('?year=2024&at=49.28135,-123.09969,14.5&place=49.281347,-123.099687', years),
  ).toEqual({
    filters: { ...DEFAULT_FILTERS, years: [2024] },
    location: here,
    position: { latitude: 49.28135, longitude: -123.09969, zoom: 14.5 },
  })
})

test.each([
  'at=34.05,-118.24,10',
  'at=0,0,10',
  'at=49,-123,18.51',
  `at=49,-123,${'9'.repeat(400)}`,
  'at=<script>alert(1)</script>',
  'place=51.5,-0.12',
  'place=%3Cimg%20onerror%3D1%3E',
  'turn=180.1',
  'turn=1e2',
  'turn=10&turn=20',
  'tilt=65.1',
  'tilt=-1',
  'flat=0',
  'flat=true',
])('opens the default for a damaged %s', (damaged) => {
  expect(readView(`?${damaged}`, years)).toEqual({ filters: DEFAULT_FILTERS })
})

test('a damaged turn or tilt keeps the rest of the map', () => {
  expect(readView('?at=49,-123,14&turn=400&tilt=30', years)).toEqual({
    filters: DEFAULT_FILTERS,
    position: { latitude: 49, longitude: -123, zoom: 14 },
    tilt: 30,
  })
})

test.each([
  [{ latitude: 49.281348, longitude: -123.099687 }, 1],
  [{ latitude: 49.281349, longitude: -123.0997 }, 1],
  [{ latitude: 49.282, longitude: -123.099687 }, undefined],
])('finds the Location at %j', (place, expected) => {
  expect(findLocation(place, crashes)).toBe(expected)
})

test('a Location can be gone from the Edition', () => {
  expect(
    findLocation(here, { latitudes: new Int32Array(), longitudes: new Int32Array() }),
  ).toBeUndefined()
})

test('a link from a short landscape screen keeps its zoom', () => {
  const position = { latitude: 54, longitude: -125, zoom: 2.99 }
  expect(readView(writeView({ filters: DEFAULT_FILTERS, position }), years).position).toEqual(
    position,
  )
})
