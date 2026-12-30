import { expect, test } from 'vitest'

import { DEFAULT_FILTERS } from './filters'
import { makeShare } from './share-text'

test('shares a Location with a row for each Edition year', () => {
  expect(
    makeShare({
      byYear: Uint32Array.of(290, 335, 292, 353, 357),
      filters: DEFAULT_FILTERS,
      place: { municipality: 'Vancouver', name: 'Knight St and SE Marine Dr' },
      query: '?place=49.211079,-123.077129',
      years: [2021, 2022, 2023, 2024, 2025],
    }).text,
  ).toBe(`Knight St and SE Marine Dr, Vancouver
1,627 crashes, 2021–2025

2021 🟦🟦🟦🟦🟦 290
2022 🟦🟦🟦🟦🟦🟦 335
2023 🟦🟦🟦🟦🟦 292
2024 🟦🟦🟦🟦🟦🟦 353
2025 🟦🟦🟦🟦🟦🟦 357

https://crashes.logankuzyk.com/?place=49.211079,-123.077129`)
})

test('shares a quiet Location by naming only the years with Crashes', () => {
  expect(
    makeShare({
      byYear: Uint32Array.of(1, 1, 1, 0, 0),
      filters: DEFAULT_FILTERS,
      place: { municipality: 'Vancouver', name: 'Yew St and W 38th Ave' },
      query: '?place=49.237362,-123.158435',
      years: [2021, 2022, 2023, 2024, 2025],
    }).text,
  ).toBe(`Yew St and W 38th Ave, Vancouver
3 crashes in 2021, 2022 and 2023

https://crashes.logankuzyk.com/?place=49.237362,-123.158435`)
})

test('shares the filtered total across BC and scales up a nonzero year to at least one square', () => {
  expect(
    makeShare({
      byYear: Uint32Array.of(1, 0, 10_717),
      filters: { ...DEFAULT_FILTERS, involved: ['cyclist'] },
      query: '?involved=cyclist',
      years: [2023, 2024, 2025],
    }).text,
  ).toBe(`Cyclist crashes
10,718 crashes across BC, 2023–2025

2023 🟦 1
2024 0
2025 🟦🟦🟦🟦🟦🟦 10,717

https://crashes.logankuzyk.com/?involved=cyclist`)
})

test('shares the map for chosen years, naming them', () => {
  expect(
    makeShare({
      byYear: Uint32Array.of(2, 3),
      filters: { ...DEFAULT_FILTERS, years: [2025] },
      query: '?year=2025',
      years: [2024, 2025],
    }).text,
  ).toBe(`BC Crash Map
3 crashes on the map in 2025

https://crashes.logankuzyk.com/?year=2025

Look up an intersection you know.`)
})

test('shares the site with an invitation and one square per Crash when those squares fit', () => {
  expect(
    makeShare({
      byYear: Uint32Array.of(2, 3),
      filters: DEFAULT_FILTERS,
      query: '',
      years: [2024, 2025],
    }).text,
  ).toBe(`BC Crash Map
5 crashes on the map, 2024–2025

2024 🟦🟦 2
2025 🟦🟦🟦 3

https://crashes.logankuzyk.com/

Look up an intersection you know.`)
})

test.each([
  [[2023], '0 crashes in 2023'],
  [[], '0 crashes, 2021–2025'],
])('a Location with no Crashes in %j says which years were counted', (chosen, line) => {
  const { text } = makeShare({
    byYear: Uint32Array.of(4, 0, 0, 0, 0).fill(0, chosen.length ? 1 : 0),
    filters: { ...DEFAULT_FILTERS, years: chosen },
    place: { municipality: 'Vancouver', name: 'Yew St and W 38th Ave' },
    query: '?place=49.237362,-123.158435',
    years: [2021, 2022, 2023, 2024, 2025],
  })
  expect(text.split('\n')[1]).toBe(line)
})
