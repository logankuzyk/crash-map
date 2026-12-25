import words from '@words'
import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'

import { readCrashes } from './crashes'
import { readNames } from './names'
import { searchPlaces } from './search'
import { buildSearchIndex } from './search-index'

const fixture = async (file: string) =>
  new Uint8Array(await readFile(new URL(`../fixtures/data/${file}`, import.meta.url))).buffer
const crashes = await readCrashes(await fixture('crashes.bin.gz'))
const names = await readNames(await fixture('names.json.gz'), crashes)
const index = buildSearchIndex(crashes, names)

test('opens the Intersection when its streets are typed in either order', () => {
  for (const query of ['Kite Lane & SE 28th Ave', '28 Avenue South East at Kite']) {
    expect(searchPlaces(index, query)).toMatchObject({
      kind: 'matches',
      places: [
        {
          kind: 'intersection',
          location: 0,
          municipality: 'Juniper Bay',
          streets: ['Kite Lane', 'SE 28th Ave', 'Kite Lane Offramp', 'Turning Lane'],
        },
      ],
    })
  }
})

test('returns the Location name for an Intersection and a Block', () => {
  expect(firstPlace(index, 'Kite Lane & SE 28th Ave')).toMatchObject({
    name: 'SE 28th Ave and Kite Lane',
  })
  expect(firstPlace(index, 'Kite Lane & SE 28th Ave')).not.toHaveProperty('alsoStreet')
  expect(firstPlace(index, '151 Kite Lane')).toMatchObject({ name: '101–199 Kite Lane' })
})

test('fits just the street in its Municipality, preferring the current view among equal matches', () => {
  const result = searchPlaces(index, 'Kite Lane', [-123.235, 49.135])
  expect(result.kind === 'matches' && result.places[0]).toEqual({
    bounds: [-123.234561, 49.1349, -123.234561, 49.1389],
    kind: 'street',
    municipality: 'Fern Harbour',
    streets: ['Kite Lane'],
  })
})

test('fits a Municipality using every Location in its bounds', () => {
  expect(searchPlaces(index, 'fern harb')).toEqual({
    kind: 'matches',
    places: [
      {
        bounds: [-123.234561, 49.1349, -123.234561, 49.1429],
        kind: 'municipality',
        municipality: 'Fern Harbour',
      },
    ],
  })
})

test('opens a named Location', () => {
  expect(searchPlaces(index, 'juniper fern bridge')).toMatchObject({
    kind: 'matches',
    places: [{ kind: 'named', location: 6, municipality: 'Juniper Bay' }],
  })
})

test.each([
  'Kite Lane and No. 5 Road, Fern Harbour',
  'No 5 Rd / Kite Ln Fern Harbour',
  'no 5 road kite',
  'no 5 road kite fern harb',
  'no 5 road kite fern harour',
  'Fern Harbour, No 5 Rd and Kite Ln',
  'Fern Harbour No 5 Rd and Kite Ln',
])('finds an Intersection with %s', (query) => {
  const result = searchPlaces(index, query)
  expect(result.kind === 'matches' && result.places[0]).toMatchObject({
    kind: 'intersection',
    location: 8,
  })
})

test.each(['no 5 road and kite, unknowable', 'unfindable place'])(
  'has no match for %s',
  (query) => {
    expect(searchPlaces(index, query)).toMatchObject({ kind: 'no-match' })
  },
)

test.each(['no 5 road and kite juniper bay', 'no 5 road and kite, Juniper Bay'])(
  'looks outside the Municipality when it has no match for %s',
  (query) => {
    expect(searchPlaces(index, query)).toMatchObject({
      kind: 'matches',
      outsideMunicipality: true,
      places: [{ kind: 'intersection', location: 8, municipality: 'Fern Harbour' }],
    })
  },
)

test('ranks fallback Places by distance from the typed Municipality before the view', () => {
  const nearby = blocks([
    ['High St', 'Home Town', 49, 1],
    ['Maple St', 'Near Town', 49.1, 1],
    ['Maple St', 'Far Town', 51, 12],
  ])
  expect(searchPlaces(nearby, 'maple st, home town', [-123, 51])).toMatchObject({
    kind: 'matches',
    outsideMunicipality: true,
    places: [
      { kind: 'street', municipality: 'Near Town' },
      { kind: 'street', municipality: 'Far Town' },
    ],
  })
})

test('keeps a typo match in the typed Municipality ahead of matches elsewhere', () => {
  const nearby = blocks([
    ['Maple St', 'Home Town', 49, 1],
    ['Mapple St', 'Near Town', 49.1, 99],
  ])
  expect(searchPlaces(nearby, 'mapple st, home town', [-123, 49.1])).toEqual({
    kind: 'matches',
    places: [
      {
        bounds: [-123, 49, -123, 49],
        kind: 'street',
        municipality: 'Home Town',
        streets: ['Maple St'],
      },
    ],
  })
})

test.each(['Turning Lane', 'Kite Lane Offramp'])('does not offer %s as a street', (query) => {
  const result = searchPlaces(index, query)
  if (result.kind === 'matches') {
    expect(result.places).not.toContainEqual(expect.objectContaining({ kind: 'street' }))
  }
})

test('keeps blank text and postal codes distinct from a no match', () => {
  expect(searchPlaces(index, '  ')).toEqual({ kind: 'empty' })
  expect(searchPlaces(index, 'V5K 0A1')).toEqual({ kind: 'postal-code' })
  expect(searchPlaces(index, '  v6b  ')).toEqual({ kind: 'postal-code' })
  expect(searchPlaces(index, 'unfindable place')).toEqual({
    kind: 'no-match',
    message: words.search.no_match,
  })
})

test.each([
  '151 Kite Lane, BC',
  '151 Kite Lane, B.C. V5K 0A1, Canada',
  '151 Kite Lane British Columbia',
])('ignores the postal suffix on %s', (query) => {
  expect(firstPlace(index, query)).toMatchObject({ address: 'exact', kind: 'block', location: 2 })
})

test.each([
  '201-151 Kite Lane',
  '#201 151 Kite Lane',
  'Suite 201, 151 Kite Lane',
  'Unit B - 151 Kite Lane',
  'apt. 5 151 Kite Lane',
  '151a Kite Lane',
])('opens the civic number in %s', (query) => {
  expect(firstPlace(index, query)).toMatchObject({ address: 'exact', kind: 'block', location: 2 })
})

test('recognizes a postal-code prefix only when there is no Place text', () => {
  expect(searchPlaces(index, 'v6a 1a BC Canada')).toEqual({ kind: 'postal-code' })
  expect(searchPlaces(index, 'BC')).toEqual({ kind: 'empty' })
  expect(searchPlaces(index, '151 1/2 Kite Lane')).toMatchObject({ kind: 'no-match' })
})

test('opens the Block whose range covers the address', () => {
  const result = searchPlaces(index, '151 kite lane, Juniper Bay')
  expect(result).toEqual({
    kind: 'matches',
    places: [
      {
        address: 'exact',
        block: [101, 199, 'odd'],
        kind: 'block',
        location: 2,
        municipality: 'Juniper Bay',
        name: '101–199 Kite Lane',
        streets: ['Kite Lane'],
      },
    ],
  })
})

test.each([
  ['360 Kite', 4],
  ['150 Kite', 2],
])(
  'offers the nearest Block and whole street when %s fits no Block on its side',
  (query, location) => {
    const result = searchPlaces(index, query + ', Juniper Bay')
    expect(result).toMatchObject({
      kind: 'matches',
      places: [
        { address: 'nearest', kind: 'block', location },
        { address: 'whole-street', kind: 'street', streets: ['Kite Lane'] },
      ],
    })
  },
)

test.each([
  ['60 kite, Juniper Bay', 2],
  ['550 kite, Juniper Bay', 4],
])('offers the nearest Block and whole street at either end for %s', (query, location) => {
  expect(searchPlaces(index, query)).toMatchObject({
    kind: 'matches',
    places: [
      { address: 'nearest', kind: 'block', location },
      { address: 'whole-street', kind: 'street' },
    ],
  })
})

test.each(['700 kite, Juniper Bay', '200 kite, Fern Harbour'])(
  'fits the whole street when %s is too far from the estimate or has only one known Block',
  (query) => {
    expect(searchPlaces(index, query)).toMatchObject({
      kind: 'matches',
      places: [{ address: 'whole-street', kind: 'street', streets: ['Kite Lane'] }],
    })
  },
)

test.each(['brxmble', 'bramle', 'brammble', 'barmble', 'mckxnzxe'])(
  'matches small typos in %s',
  (query) => {
    expect(firstPlace(index, query)).toMatchObject({
      kind: 'street',
      streets: [query.startsWith('mc') ? 'McKenzie Rd' : 'Bramble Path'],
    })
  },
)

test('does not apply letter edits to street numbers or two edits to a short word', () => {
  expect(searchPlaces(index, '29th Ave')).toMatchObject({ kind: 'no-match' })
  expect(searchPlaces(index, 'braxxle')).toMatchObject({ kind: 'no-match' })
})

test('takes the narrowest covering Block on the right side', () => {
  const overlapping = buildSearchIndex(crashes, {
    ...names,
    block: names.block.map((range, i) => {
      if (i === 3) return [140, 160, 'even']
      if (i === 4) return [140, 160, 'odd']
      return range
    }),
  })
  expect(firstPlace(overlapping, '151 Kite Juniper Bay')).toMatchObject({
    address: 'exact',
    kind: 'block',
    location: 4,
  })
  expect(firstPlace(overlapping, '150 Kite Juniper Bay')).toMatchObject({
    address: 'exact',
    kind: 'block',
    location: 3,
  })
})

test('fits the whole street when bracketing Blocks are more than 250 m from the estimate', () => {
  const stretched = buildSearchIndex(
    {
      ...crashes,
      latitudes: crashes.latitudes.map((latitude, i) => (i === 4 ? latitude + 10_000 : latitude)),
    },
    names,
  )
  expect(searchPlaces(stretched, '375 Kite Juniper Bay')).toMatchObject({
    kind: 'matches',
    places: [{ address: 'whole-street', kind: 'street' }],
  })
})

test('distinguishes number streets, ordinal names, addresses and the direction on a street', () => {
  const numbered = blocks([
    ['56 Ave', 'Surrey', 49, 1],
    ['Main St', 'Surrey', 49, 12],
    ['E 1st Ave', 'Surrey', 49, 1],
    ['W 1st Ave', 'Surrey', 49, 12],
  ])
  expect(firstPlace(numbered, '56 avenue')).toMatchObject({ kind: 'street', streets: ['56 Ave'] })
  expect(firstPlace(numbered, '56 Main Street')).toMatchObject({
    address: 'exact',
    kind: 'block',
    streets: ['Main St'],
  })
  expect(firstPlace(numbered, 'first avenue east')).toMatchObject({
    kind: 'street',
    streets: ['E 1st Ave'],
  })
  expect(firstPlace(numbered, '50 w first')).toMatchObject({
    address: 'exact',
    kind: 'block',
    streets: ['W 1st Ave'],
  })
})

test('keeps Saint in the name and expands a type only in the type position', () => {
  const saints = blocks([
    ["St John's St", 'Port Moody', 49, 1],
    ["St John's Dr", 'Port Moody', 49, 12],
    ["St John's Pky", 'Port Moody', 49, 2],
  ])
  expect(firstPlace(saints, 'Saint Johns Street')).toMatchObject({
    kind: 'street',
    streets: ["St John's St"],
  })
  expect(firstPlace(saints, 'St. Johns Parkway')).toMatchObject({
    kind: 'street',
    streets: ["St John's Pky"],
  })
  expect(firstPlace(saints, 'Saint Johns Str')).toMatchObject({
    kind: 'street',
    streets: ["St John's St"],
  })
  expect(firstPlace(saints, 'Saint Johns Stret')).toMatchObject({
    kind: 'street',
    streets: ["St John's St"],
  })
})

test('can find a multi-word Municipality that ends in another Municipality name', () => {
  const west = blocks([
    ['Main St', 'Vancouver', 49, 12],
    ['Main St', 'West Vancouver', 50, 2],
  ])
  expect(firstPlace(west, 'West Vancouver')).toMatchObject({
    kind: 'municipality',
    municipality: 'West Vancouver',
  })
  expect(firstPlace(west, 'Main Street West Vancouver')).toMatchObject({
    kind: 'street',
    municipality: 'West Vancouver',
  })
})

test('ranks text quality first, then the view, then Crashes including Parking crashes', () => {
  const ranked = blocks([
    ['Dunham Ave', 'Hill Town', 50, 1],
    ['Dunham Ave', 'Park Town', 51, 99],
    ['Dunhama Ave', 'Hill Town', 50, 1],
    ['Durham Ave', 'Park Town', 51, 99],
  ])
  expect(firstPlace(ranked, 'dunham')).toMatchObject({
    municipality: 'Park Town',
    streets: ['Dunham Ave'],
  })
  const result = searchPlaces(ranked, 'dunham', [-124, 49.5, -122, 50.5])
  expect(result.kind === 'matches' && result.places).toMatchObject([
    { municipality: 'Hill Town', streets: ['Dunham Ave'] },
    { municipality: 'Park Town', streets: ['Dunham Ave'] },
    { streets: ['Dunhama Ave'] },
    { streets: ['Durham Ave'] },
  ])
})

test('ranks a matching street in the view before an unqualified spelling farther away', () => {
  const variants = blocks([
    ['Georgia St', 'Near Town', 49, 3],
    ['W Georgia St', 'Far Town', 51, 12],
  ])
  expect(firstPlace(variants, 'Georgia St')).toMatchObject({ streets: ['W Georgia St'] })
  const result = searchPlaces(variants, 'Georgia', [-124, 50.5, -122, 51.5])
  expect(result.kind === 'matches' && result.places[0]).toMatchObject({ streets: ['W Georgia St'] })
})

test('does not take a street beside a joining word as a Municipality', () => {
  const places = blocks([
    ['Main St', 'Robson', 49, 12],
    ['Robson St', 'Near Town', 49, 1],
  ])
  for (const joiner of ['and', '&', 'at', '/']) {
    expect(searchPlaces(places, 'Robson ' + joiner + ' Main')).toMatchObject({ kind: 'no-match' })
    expect(searchPlaces(places, 'Main ' + joiner + ' Robson')).toMatchObject({ kind: 'no-match' })
  }
})

test('only treats bare digits as a house number', () => {
  const numbered = blocks([['Main St', 'Near Town', 49, 12]])
  expect(firstPlace(numbered, '56th main')).toMatchObject({ kind: 'no-match' })
  expect(firstPlace(numbered, 'fifth main')).toMatchObject({ kind: 'no-match' })
})

test('keeps suggestions to eight Places', () => {
  const many = blocks(Array.from({ length: 12 }, (_, i) => ['Main St', `Town ${i}`, 49, 1]))
  const result = searchPlaces(many, 'Main St')
  expect(result.kind === 'matches' && result.places).toHaveLength(8)
})

function firstPlace(data: typeof index, query: string) {
  const result = searchPlaces(data, query)
  return result.kind === 'matches' ? result.places[0] : result
}

function blocks(rows: [street: string, municipality: string, latitude: number, crashes: number][]) {
  const streets = [...new Set(rows.map(([street]) => street))]
  const municipalities = [...new Set(rows.map(([, municipality]) => municipality))]
  return buildSearchIndex(
    {
      codes: Uint16Array.from(rows, () => 0x4000),
      counts: Uint16Array.from(rows, ([, , , count]) => count),
      firstGroup: Uint32Array.from({ length: rows.length + 1 }, (_, i) => i),
      latitudes: Int32Array.from(rows, ([, , latitude]) => latitude * 1e6),
      longitudes: Int32Array.from(rows, () => -123e6),
      months: new Uint8Array(rows.length),
    },
    {
      block: rows.map(() => [50, 99, 'all']),
      kind: rows.map(() => 'block'),
      locationName: rows.map(() => null),
      municipalities,
      municipalityId: rows.map(([, municipality]) => municipalities.indexOf(municipality)),
      omittedStreetIds: rows.map(() => null),
      streetAliases: {},
      streetIds: rows.map(([street]) => [streets.indexOf(street)]),
      streets,
    },
  )
}

test('opens a numbered Block with a generic street label without offering it as a street', () => {
  const access = blocks([['Mall Access', 'Juniper Bay', 49, 1]])
  expect(firstPlace(access, '56 Mall Access')).toMatchObject({
    address: 'exact',
    kind: 'block',
    streets: ['Mall Access'],
  })
  expect(searchPlaces(access, '100 Mall Access')).toMatchObject({ kind: 'no-match' })
  expect(searchPlaces(access, 'Mall Access')).toMatchObject({ kind: 'no-match' })
})
