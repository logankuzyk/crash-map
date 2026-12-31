import { expect, test } from 'vitest'

import { rankLocations } from './rank'

test('ranks only Locations In view by their filtered Crash counts', () => {
  const inView = Uint32Array.of(0, 1, 2, 3, 4, 5, 6)
  expect(rankLocations(inView, Uint32Array.of(4, 2, 14, 0, 7, 1, 5, 100))).toEqual({
    places: [
      { count: 14, location: 2, rank: 1 },
      { count: 7, location: 4, rank: 2 },
      { count: 5, location: 6, rank: 3 },
      { count: 4, location: 0, rank: 4 },
      { count: 2, location: 1, rank: 5 },
    ],
    tied: 0,
  })
  expect(rankLocations(inView, Uint32Array.of(0, 2, 1, 0, 3, 1, 9, 100)).places).toEqual([
    { count: 9, location: 6, rank: 1 },
    { count: 3, location: 4, rank: 2 },
    { count: 2, location: 1, rank: 3 },
    { count: 1, location: 2, rank: 4 },
    { count: 1, location: 5, rank: 4 },
  ])
})

test('ties share a rank and count only omitted Locations tied with the last row', () => {
  expect(
    rankLocations(
      Uint32Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8, 9),
      Uint32Array.of(2, 2, 2, 9, 5, 5, 2, 4, 4, 4),
    ),
  ).toEqual({
    places: [
      { count: 9, location: 3, rank: 1 },
      { count: 5, location: 4, rank: 2 },
      { count: 5, location: 5, rank: 2 },
      { count: 4, location: 7, rank: 4 },
      { count: 4, location: 8, rank: 4 },
    ],
    tied: 1,
  })
})

test('fills the list with Locations with one Crash', () => {
  expect(
    rankLocations(Uint32Array.of(0, 1, 2, 3, 4, 5, 6), Uint32Array.of(1, 4, 1, 0, 1, 3, 1)),
  ).toEqual({
    places: [
      { count: 4, location: 1, rank: 1 },
      { count: 3, location: 5, rank: 2 },
      { count: 1, location: 0, rank: 3 },
      { count: 1, location: 2, rank: 3 },
      { count: 1, location: 4, rank: 3 },
    ],
    tied: 1,
  })
})

test('hides the ranking with fewer than two Locations with Crashes', () => {
  expect(rankLocations(Uint32Array.of(0, 1, 2), Uint32Array.of(0, 4, 0, 19))).toEqual({
    places: [],
    tied: 0,
  })
})
