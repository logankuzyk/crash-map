import { expect, test } from 'vitest'

import { rankInMunicipalities } from './municipality-rank'

/** The ranks of Locations that are all in one Municipality. */
const rank = (...counts: number[]) => [
  ...rankInMunicipalities(Uint32Array.from(counts), {
    municipalities: ['Juniper Bay'],
    municipalityId: counts.map(() => 0),
  }),
]

test('ranks each Municipality on its own', () => {
  const ranks = rankInMunicipalities(Uint32Array.of(30, 50, 40, 20), {
    municipalities: ['Juniper Bay', 'Alder Falls'],
    municipalityId: [0, 1, 0, 1],
  })
  expect([0, 1, 2, 3].map((location) => ranks.get(location)?.place)).toEqual([2, 1, 1, 2])
})

test('skips places after a tie', () => {
  expect(rank(20, 30, 20, 10)).toEqual([
    [1, { place: 1, tied: false }],
    [0, { place: 2, tied: true }],
    [2, { place: 2, tied: true }],
    [3, { place: 4, tied: false }],
  ])
})

test('needs at least 10 Crashes', () => {
  expect(rank(10, 9)).toEqual([[0, { place: 1, tied: false }]])
  expect(rank(9, 9)).toEqual([])
})

test('stops at ten Locations', () => {
  const counts = Array.from({ length: 12 }, (_, i) => 40 - i)
  expect(rank(...counts).map(([, { place }]) => place)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
})

test('leaves out a tie that runs past ten Locations', () => {
  const nine = Array.from({ length: 9 }, (_, i) => 40 - i)
  expect(rank(...nine, 12)).toHaveLength(10)
  expect(rank(...nine, 12, 12)).toHaveLength(9)
  expect(rank(...nine.slice(1), 12, 12)).toHaveLength(10)
})
