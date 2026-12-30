import { highlights, years } from '@data/edition.json'
import words from '@words'
import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'

import { readCrashes } from './crashes'
import { DEFAULT_FILTERS } from './filters'
import { BC } from './map/bounds'
import { readNames } from './names'
import { createSearch } from './search'
import { buildSearchIndex } from './search-index'
import { results, suggestions, targetFor } from './search-results'

const fixture = async (file: string) =>
  new Uint8Array(await readFile(new URL(`../fixtures/data/${file}`, import.meta.url))).buffer
const crashes = await readCrashes(await fixture('crashes.bin.gz'))
const names = await readNames(await fixture('names.json.gz'), crashes)
const search = createSearch(buildSearchIndex(crashes, names), years)
const find = (query: string) => results(search(query), names)

test('Highlights need no names and replace every filter', () => {
  expect(suggestions).toHaveLength(6)
  for (const [i, { filters, line, target, title }] of highlights.entries()) {
    const row = suggestions[i]!
    expect(row).toMatchObject({ label: title, line })
    expect(row.filters).toEqual({ ...DEFAULT_FILTERS, ...filters })
    expect(targetFor(row.target, crashes)).toEqual(
      target.kind === 'location'
        ? { kind: 'location', location: 0 }
        : { bounds: target.name === 'BC' ? BC : target.bounds!.map((n) => n / 1e6), kind: 'area' },
    )
  }
})

test('plain Places keep filters and explain a missing Block', () => {
  const { rows } = find('150 Kite, Juniper Bay')
  expect(rows[0]).toMatchObject({
    label: 'Nearest block with crashes: 101–199 Kite Lane',
    line: 'Juniper Bay',
    target: { kind: 'location', location: 2 },
  })
  expect(rows[1]).toMatchObject({ label: 'Kite Lane (whole street)', target: { kind: 'area' } })
  for (const row of rows) expect(row.filters).toBeUndefined()
})

test('names the Municipality searched even when showing a different one', () => {
  const { note, rows } = find('No 5 Rd and Kite Lane, Juniper Bay')
  expect(note).toBe('Nothing in Juniper Bay. Showing the closest matches.')
  expect(rows[0]?.line).toBe('Fern Harbour')
})

test('previews the replacement filters and names words left out', () => {
  const { rows } = find('dangerous cyclist crashes in Juniper Bay 2024')
  expect(rows[0]).toMatchObject({
    filters: { ...DEFAULT_FILTERS, involved: ['cyclist'], years: [2024] },
    label: 'Cyclist · 2024, Juniper Bay',
    line: 'Ignoring “dangerous”.',
    target: { kind: 'area' },
  })
  expect(rows[1]?.filters).toBeUndefined()
  expect(find('cyclist crashes').rows[0]?.target).toBeUndefined()
})

test('explains searches with no selectable result', () => {
  for (const [query, note] of [
    ['V5T 1A1', words.search.postal_code],
    ['without cyclists', words.search.exclusion],
    ['xyzzy sempiternal', words.search.no_match],
  ] as const)
    expect(find(query)).toEqual({ note, rows: [] })
})

test('most shows the Location it will mark and the filters without changing other Places', () => {
  const { rows } = find('most pedestrian crashes in BC')
  expect(rows[0]).toMatchObject({
    label: 'Most crashes: Pedestrian, BC',
    line: 'SE 28th Ave and Kite Lane, Juniper Bay',
    target: { kind: 'location', location: 0 },
  })
})

test('a typed result and a plain Place both name an omitted street', () => {
  const place = {
    alsoStreet: 'Third St',
    kind: 'intersection' as const,
    location: 0,
    municipality: 'Juniper Bay',
    name: 'First St and Second St',
    streets: ['First St', 'Second St', 'Third St'],
  }
  const { rows } = results(
    {
      first: {
        filters: { ...DEFAULT_FILTERS, involved: ['cyclist'] },
        ignored: [],
        most: false,
        place,
        province: false,
        target: { kind: 'location', location: 0 },
      },
      kind: 'typed',
      places: [place],
    },
    names,
  )
  expect(rows.map((row) => row.line)).toEqual([
    'Juniper Bay · also Third St',
    'Juniper Bay · also Third St',
  ])
  expect(rows[0]?.label).toBe('Cyclist, First St and Second St')
  expect(rows[1]?.filters).toBeUndefined()
})
