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

test.each([
  [
    'gives a small year at least one square',
    [1, 0, 300],
    ['2023 🟦 1', '2024 0', '2025 🟦🟦🟦🟦🟦🟦 300'],
  ],
  [
    'draws one square per Crash when they fit',
    [0, 2, 3],
    ['2023 0', '2024 🟦🟦 2', '2025 🟦🟦🟦 3'],
  ],
])('a Location %s', (_, byYear, rows) => {
  const { text } = makeShare({
    byYear: Uint32Array.from(byYear),
    filters: DEFAULT_FILTERS,
    place: { municipality: 'Vancouver', name: 'Yew St and W 38th Ave' },
    query: '?place=49.237362,-123.158435',
    years: [2023, 2024, 2025],
  })
  expect(text.split('\n\n')[1]).toBe(rows.join('\n'))
})

test('shares the site name, tagline and plain link without a Location', () => {
  expect(makeShare()).toEqual({
    link: 'https://crashes.logankuzyk.com/',
    text: `BC Crash Map
Explore five years of crashes reported to ICBC, corner by corner.

https://crashes.logankuzyk.com/`,
  })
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
