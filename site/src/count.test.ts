import { expect, test } from 'vitest'

import { countByMonth, createCounter } from './count'
import type { Crashes } from './crashes'
import { DEFAULT_FILTERS, type FilterState, sameFilters } from './filters'

const YEARS = [2024, 2025]

const PEDESTRIAN = 1 << 9
const CYCLIST = 1 << 10
const MOTORCYCLE = 1 << 11
const HEAVY_VEHICLE = 1 << 12
const ANIMAL = 1 << 13
const CASUALTY = 1 << 8
const PARKING = 1 << 14

// Each count is a different power of two, so a total says exactly which groups were counted.
const crashes = made(
  [
    [group({}), 1, 11],
    [group({ flags: PEDESTRIAN, time: 1, type: 1, year: 1 }), 2],
    [group({ flags: CYCLIST | CASUALTY, time: 2, type: 2 }), 4],
    [group({ flags: PEDESTRIAN | CYCLIST, time: 3, type: 3, year: 1 }), 8],
  ],
  [
    [group({ flags: MOTORCYCLE, type: 4 }), 16],
    [group({ flags: HEAVY_VEHICLE, type: 5 }), 32],
    [group({ flags: ANIMAL, time: 3, type: 6, year: 1 }), 64],
    [group({ flags: PARKING }), 128],
    [group({ flags: PARKING | CASUALTY | PEDESTRIAN, year: 1 }), 256],
  ],
  [],
)

test.each<[string, Partial<FilterState>, number[]]>([
  ['the default view leaves out Parking crashes', {}, [15, 112, 0]],
  ['one year', { years: [2024] }, [5, 48, 0]],
  ['two years widen', { years: [2024, 2025] }, [15, 112, 0]],
  ['a year the Edition lacks matches nothing', { years: [2019] }, [0, 0, 0]],
  ['one Time of day', { times: ['overnight'] }, [1, 48, 0]],
  ['two Times of day widen', { times: ['morning', 'evening'] }, [10, 64, 0]],
  ['one Involved', { involved: ['pedestrian'] }, [10, 0, 0]],
  ['a Crash matching two choices counts once', { involved: ['pedestrian', 'cyclist'] }, [14, 0, 0]],
  [
    'the other Involved choices',
    { involved: ['motorcycle', 'heavy-vehicle', 'animal'] },
    [0, 112, 0],
  ],
  ['Crash types widen', { types: ['rear-end', 'single-vehicle'] }, [3, 0, 0]],
  ['the rest of the Crash types', { types: ['side-impact', 'sideswipe'] }, [12, 0, 0]],
  ['the last Crash types', { types: ['head-on', 'other', 'unclear'] }, [0, 112, 0]],
  ['Injury or death only', { casualtyOnly: true }, [4, 0, 0]],
  ['parking included', { includeParking: true }, [15, 496, 0]],
  ['both switches', { casualtyOnly: true, includeParking: true }, [4, 256, 0]],
  ['separate filters narrow', { involved: ['pedestrian', 'cyclist'], years: [2024] }, [4, 0, 0]],
  [
    'a filter and a switch narrow',
    { includeParking: true, involved: ['pedestrian'], years: [2025] },
    [10, 256, 0],
  ],
  ['nothing left', { times: ['overnight'], types: ['head-on'], years: [2025] }, [0, 0, 0]],
])('%s', (_, chosen, expected) => {
  const count = createCounter(crashes, YEARS)

  const { perLocation, total } = count({ ...DEFAULT_FILTERS, ...chosen })

  expect([...perLocation]).toEqual(expected)
  expect(total).toBe(expected.reduce((sum, n) => sum + n))
})

test('a recount reuses the array and starts from nothing', () => {
  const count = createCounter(crashes, YEARS)

  const first = count(DEFAULT_FILTERS)
  const second = count({ ...DEFAULT_FILTERS, years: [2024] })

  expect(second.perLocation).toBe(first.perLocation)
  expect([...second.perLocation]).toEqual([5, 48, 0])
})

test.each<[Partial<FilterState>, number[][]]>([
  [
    {},
    [
      [4, ...Array(10).fill(0), 1],
      [10, ...Array(11).fill(0)],
    ],
  ],
  [
    { casualtyOnly: true, involved: ['cyclist'], times: ['afternoon'], types: ['side-impact'] },
    [[4, ...Array(11).fill(0)], Array(12).fill(0)],
  ],
  [{ casualtyOnly: true, includeParking: true }, [[4, ...Array(11).fill(0)], Array(12).fill(0)]],
])('counts months for the chosen Locations with filters %j', (chosen, expected) => {
  const { byMonth, byYear } = countByMonth(crashes, YEARS, new Set([0, 2]), {
    ...DEFAULT_FILTERS,
    ...chosen,
    years: [2025],
  })

  expect(byMonth.map((months) => [...months])).toEqual(expected)
  expect([...byYear]).toEqual(expected.map((months) => months.reduce((sum, n) => sum + n, 0)))
})

test('counts Parking crashes in the chosen Locations when included', () => {
  const { byYear } = countByMonth(crashes, YEARS, new Set([1]), {
    ...DEFAULT_FILTERS,
    casualtyOnly: true,
    includeParking: true,
    years: [2024],
  })

  expect([...byYear]).toEqual([0, 256])
})

test('filters are the same whatever order their choices were made in', () => {
  const one: FilterState = {
    ...DEFAULT_FILTERS,
    times: ['morning', 'evening'],
    years: [2025, 2024],
  }
  const other: FilterState = { ...one, times: ['evening', 'morning'], years: [2024, 2025] }

  expect(sameFilters(one, other)).toBe(true)
  expect(sameFilters(one, { ...other, casualtyOnly: true })).toBe(false)
  expect(sameFilters(one, { ...other, times: ['evening'] })).toBe(false)
  expect(sameFilters(DEFAULT_FILTERS, JSON.parse(JSON.stringify(DEFAULT_FILTERS)))).toBe(true)
})

function group({ flags = 0, time = 0, type = 0, year = 0 }): number {
  return year | (time << 3) | (type << 5) | flags
}

function made(...locations: [code: number, count: number, month?: number][][]): Crashes {
  const groups = locations.flat()
  let end = 0
  return {
    codes: Uint16Array.from(groups, ([code]) => code),
    counts: Uint16Array.from(groups, ([, count]) => count),
    firstGroup: Uint32Array.from([0, ...locations.map((at) => (end += at.length))]),
    latitudes: new Int32Array(locations.length),
    longitudes: new Int32Array(locations.length),
    months: Uint8Array.from(groups, ([, , month = 0]) => month),
  }
}
