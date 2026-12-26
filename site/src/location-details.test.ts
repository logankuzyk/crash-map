import { expect, test } from 'vitest'

import { DEFAULT_FILTERS } from './filters'
import { heardLine, hiddenLine, locationDetails, locationLine, yearList } from './location-details'

const years = [2021, 2022, 2023, 2024, 2025]

test('the default view gives the Edition range except for a few Crashes', () => {
  expect(locationLine(1627, false, years)).toBe('1,627 crashes here, 2021–2025')
  expect(locationLine(0, false, years)).toBe('0 crashes here, 2021–2025')
  expect(locationLine(1, false, years, [2025])).toBe('1 crash here, in 2025')
  expect(locationLine(3, false, years, [2022, 2023])).toBe('3 crashes here, in 2022 and 2023')
})

test('filtered counts agree with the number, including when the graph stays for one year', () => {
  expect(locationLine(0, true, years)).toBe('0 crashes here match your filters')
  expect(locationLine(1, true, years)).toBe('1 crash here matches your filters')
  expect(locationLine(1, true, years, [2025])).toBe('1 crash here matches your filters, in 2025')
  expect(locationLine(3, true, years, [2023, 2024, 2025])).toBe(
    '3 crashes here match your filters, in 2023, 2024 and 2025',
  )
})

test('only a majority of hidden Parking crashes gets a line', () => {
  expect(hiddenLine(2, 2)).toBeUndefined()
  expect(hiddenLine(3, 2)).toBeUndefined()
  expect(hiddenLine(0, 0)).toBeUndefined()
  expect(hiddenLine(0, 1)).toEqual({
    action: 'Show it',
    line: '1 in a parking lot or with a parked vehicle is hidden.',
  })
  expect(hiddenLine(0, 2)).toEqual({
    action: 'Show them',
    line: '2 in parking lots or with parked vehicles are hidden.',
  })
  expect(hiddenLine(12, 2525)).toEqual({
    action: 'Show them',
    line: '2,525 more in parking lots or with parked vehicles are hidden.',
  })
})

test('the graph ignores Year while shown and hidden counts follow all filters', () => {
  const crashes = {
    codes: Uint16Array.of(0, 1, 16384, 16385, 16385 + 256),
    counts: Uint16Array.of(4, 1, 50, 2, 1),
    firstGroup: Uint32Array.of(0, 5),
    latitudes: new Int32Array(1),
    longitudes: new Int32Array(1),
    months: new Uint8Array(5),
  }
  const filters = { ...DEFAULT_FILTERS, years: [2022] }
  const here = locationDetails(crashes, 0, years, filters)
  expect(here.line).toBe('1 crash here matches your filters')
  expect(here.graph?.byYear).toEqual(Uint32Array.of(4, 1, 0, 0, 0))
  expect(here.hidden?.line).toBe('3 more in parking lots or with parked vehicles are hidden.')
  const casualty = locationDetails(crashes, 0, years, { ...filters, casualtyOnly: true })
  expect(casualty.graph).toBeUndefined()
  expect(casualty.hidden?.action).toBe('Show it')
  const shown = locationDetails(crashes, 0, years, {
    ...filters,
    casualtyOnly: true,
    includeParking: true,
  })
  expect(shown.line).toBe('1 crash here matches your filters, in 2022')
  expect(shown.hidden).toBeUndefined()
})

test('years are listed with commas and "and"', () => {
  expect(yearList([2025])).toBe('2025')
  expect(yearList([2022, 2023])).toBe('2022 and 2023')
  expect(yearList([2021, 2023, 2024, 2025])).toBe('2021, 2023, 2024 and 2025')
})

test('a screen reader hears the name with the count, once the name arrives', () => {
  const line = '3 crashes here, in 2022 and 2023'
  expect(heardLine(line)).toBe(line)
  expect(heardLine(line, { municipality: 'Vancouver', name: 'Knight St and SE Marine Dr' })).toBe(
    'Knight St and SE Marine Dr, Vancouver. 3 crashes here, in 2022 and 2023',
  )
})

test('the graph appears from 5 Crashes, and the default view gives the Edition range', () => {
  const crashes = {
    codes: Uint16Array.of(0, 1, 2),
    counts: Uint16Array.of(2, 1, 2),
    firstGroup: Uint32Array.of(0, 3),
    latitudes: new Int32Array(1),
    longitudes: new Int32Array(1),
    months: new Uint8Array(3),
  }
  const here = locationDetails(crashes, 0, years, DEFAULT_FILTERS)
  expect(here.line).toBe('5 crashes here, 2021–2025')
  expect(here.graph?.byYear).toEqual(Uint32Array.of(2, 1, 2, 0, 0))
  expect(here.hidden).toBeUndefined()
  const fewer = locationDetails(
    { ...crashes, counts: Uint16Array.of(2, 1, 1) },
    0,
    years,
    DEFAULT_FILTERS,
  )
  expect(fewer.line).toBe('4 crashes here, in 2021, 2022 and 2023')
  expect(fewer.graph).toBeUndefined()
})

test('a Location with only Parking crashes says so in the default view', () => {
  const PARKING = 1 << 14
  const crashes = {
    codes: Uint16Array.of(PARKING, PARKING + 4),
    counts: Uint16Array.of(20, 5),
    firstGroup: Uint32Array.of(0, 2),
    latitudes: new Int32Array(1),
    longitudes: new Int32Array(1),
    months: new Uint8Array(2),
  }
  const here = locationDetails(crashes, 0, years, DEFAULT_FILTERS)
  expect(here.line).toBe('0 crashes here, 2021–2025')
  expect(here.hidden).toEqual({
    action: 'Show them',
    line: '25 in parking lots or with parked vehicles are hidden.',
  })
  const shown = locationDetails(crashes, 0, years, { ...DEFAULT_FILTERS, includeParking: true })
  expect(shown.line).toBe('25 crashes here match your filters')
  expect(shown.graph).toBeDefined()
})
