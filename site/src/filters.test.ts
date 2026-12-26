import { expect, test } from 'vitest'

import { activeFilterCount, chooseFilter, DEFAULT_FILTERS } from './filters'

test.each([
  { before: [], chosen: [2023], offered: [2023] },
  { before: [2023], chosen: [2024], offered: [2023, 2024] },
  { before: [2023], chosen: [], offered: [] },
  { before: [2023, 2024, 2025], chosen: [2023, 2025], offered: [2023, 2025] },
  { before: [2023, 2024], chosen: [2025], offered: [2023, 2024, 2025] },
])('updates the group from $before to $chosen', ({ before, chosen, offered }) => {
  expect(chooseFilter(before, offered)).toEqual(chosen)
})

test('counts each active group or switch once', () => {
  expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0)
  expect(
    activeFilterCount({
      ...DEFAULT_FILTERS,
      casualtyOnly: true,
      includeParking: true,
      involved: ['pedestrian', 'cyclist'],
      years: [2024, 2025],
    }),
  ).toBe(4)
})
