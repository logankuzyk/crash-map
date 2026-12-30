// `npm run test:data`: the counts on the real 2021–2025 files, against figures counted
// independently from ICBC's table. Not part of `npm test`, which runs without the data.
import words from '@words'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeAll, describe, expect, test } from 'vitest'

import { siteDataDir } from '../data-dir'
import { type Count, countByMonth, createCounter } from './count'
import { type Crashes, readCrashes } from './crashes'
import { DEFAULT_FILTERS, type FilterState, sameFilters } from './filters'
import { findLocation, readView, writeView } from './links'
import { scaleTop } from './map/frost'
import { rankInMunicipalities } from './municipality-rank'
import { locationName, readNames } from './names'
import { createSearch, searchPlaces, type SearchResult } from './search'
import { type Bounds, buildSearchIndex, type Point, type SearchIndex } from './search-index'
import { nameWords, streetWords } from './search-words'
import { fill } from './words-shape'

let crashes: Crashes
let years: number[]
let count: (filters: FilterState) => Count
let highlights: {
  filters: Partial<FilterState>
  id: string
  line: string
  target:
    { bounds: Bounds; kind: 'area' } | { kind: 'location'; latitude: number; longitude: number }
  title: string
}[]

async function read(file: string) {
  return readFile(join(siteDataDir(), file)).catch((cause) => {
    throw new Error(`No ${file} in ${siteDataDir()}. Run \`uv run build-site-data\` first.`, {
      cause,
    })
  })
}

beforeAll(async () => {
  const edition = JSON.parse((await read('edition.json')).toString())
  crashes = await readCrashes(new Uint8Array(await read('crashes.bin.gz')).buffer)
  years = edition.years
  count = createCounter(crashes, years)
  highlights = edition.highlights
})

const FIGURES: [string, Partial<FilterState>, number][] = [
  ['default view', {}, 598_393],
  ['Injury or death only', { casualtyOnly: true }, 194_083],
  ['parking included', { includeParking: true }, 1_199_939],
  ['2021', { years: [2021] }, 104_993],
  ['2025', { years: [2025] }, 127_694],
  ['Pedestrian', { involved: ['pedestrian'] }, 11_457],
  ['Pedestrian, Single vehicle', { involved: ['pedestrian'], types: ['single-vehicle'] }, 9_638],
  ['Cyclist', { involved: ['cyclist'] }, 10_718],
  ['Cyclist, Single vehicle', { involved: ['cyclist'], types: ['single-vehicle'] }, 8_752],
  ['Pedestrian or Cyclist, 2024', { involved: ['pedestrian', 'cyclist'], years: [2024] }, 4_624],
  ['Animal', { involved: ['animal'] }, 13_760],
  [
    'Animal, Evening or Overnight',
    { involved: ['animal'], times: ['evening', 'overnight'] },
    7_418,
  ],
  ['Overnight', { times: ['overnight'] }, 22_135],
  ['Overnight, Single vehicle', { times: ['overnight'], types: ['single-vehicle'] }, 9_681],
  ['Unclear', { types: ['unclear'] }, 109_699],
]

test.each(FIGURES)('%s', (_, chosen, expected) => {
  expect(count({ ...DEFAULT_FILTERS, ...chosen }).total).toBe(expected)
})

test('default-view months match the crash table', () => {
  // Sum TOTAL_CRASHES by DATE_OF_LOSS_YEAR and MONTH_OF_YEAR from crashes.csv.gz,
  // requiring both coordinates and N for both Parking flags.
  const fromCsv = [
    [7102, 6886, 7129, 7040, 7732, 8594, 8805, 8740, 9731, 10164, 10886, 12184],
    [9269, 8158, 8414, 8499, 8957, 9383, 9412, 9549, 9746, 10418, 12645, 13305],
    [9971, 9044, 8954, 9045, 10474, 10143, 9893, 9592, 10251, 10890, 11307, 10821],
    [12393, 8913, 9528, 9948, 10599, 10199, 10980, 10253, 10666, 11457, 11219, 11411],
    [10479, 9919, 9457, 10208, 10825, 10142, 11081, 10511, 10306, 11835, 11046, 11885],
  ]
  const locations = crashes.latitudes.keys()
  const { byMonth, byYear } = countByMonth(crashes, years, locations, DEFAULT_FILTERS)

  expect(byMonth.map((months) => [...months])).toEqual(fromCsv)
  expect([...byYear]).toEqual(fromCsv.map((months) => months.reduce((sum, n) => sum + n, 0)))
  expect([...byYear]).toEqual(
    years.map((year) => count({ ...DEFAULT_FILTERS, years: [year] }).total),
  )
})

test.each([
  ['Vancouver', [49.2, -123.25, 49.3, -123.02], { casualtyOnly: true }],
  ['Victoria', [48.39, -123.46, 48.5, -123.3], { involved: ['cyclist'] }],
  [
    'Prince George',
    [53.84, -122.86, 53.96, -122.68],
    { includeParking: true, times: ['overnight'] },
  ],
  ['offshore', [48.5, -125.3, 48.6, -125.2], { involved: ['animal'] }],
] satisfies [string, [number, number, number, number], Partial<FilterState>][])(
  'bars add up to the in-view count for %s',
  (name, [south, west, north, east], chosen) => {
    const filters = { ...DEFAULT_FILTERS, ...chosen }
    const locations = [...crashes.latitudes.keys()].filter((i) => {
      const lat = crashes.latitudes[i]! / 1e6
      const lon = crashes.longitudes[i]! / 1e6
      return lat >= south && lat <= north && lon >= west && lon <= east
    })
    const { perLocation } = count(filters)
    const total = locations.reduce((sum, i) => sum + perLocation[i]!, 0)
    const { byMonth, byYear } = countByMonth(crashes, years, locations, filters)
    const sum = (values: Uint32Array) => values.reduce((total, value) => total + value, 0)
    expect(byMonth.reduce((total, months) => total + sum(months), 0)).toBe(total)
    expect(sum(byYear)).toBe(total)
    console.log(`${name}: ${total} Crashes across ${locations.length} Locations`)
  },
)

test('the Location with the most Crashes in the default view', () => {
  const { perLocation } = count(DEFAULT_FILTERS)
  let top = 0
  perLocation.forEach((n, i) => {
    if (n > perLocation[top]!) top = i
  })

  expect(perLocation[top]).toBe(2_081)
  expect([crashes.latitudes[top], crashes.longitudes[top]]).toEqual([49_101_569, -122_492_803])
})

test('each Highlight says what the map counts', () => {
  expect(highlights).toHaveLength(6)
  for (const { filters, id, line, target } of highlights) {
    const { perLocation, total } = count({ ...DEFAULT_FILTERS, ...filters })
    const counted =
      target.kind === 'area'
        ? total
        : perLocation[
            crashes.latitudes.findIndex(
              (latitude, i) =>
                latitude === target.latitude && crashes.longitudes[i] === target.longitude,
            )
          ]

    expect(line.match(/\d[\d,]*/g), id).toContain(counted?.toLocaleString('en-CA'))
  }
})

test('how long a recount takes', () => {
  const times = Array.from({ length: 10 }, () =>
    FIGURES.map(([, chosen]) => {
      const start = performance.now()
      count({ ...DEFAULT_FILTERS, ...chosen })
      return performance.now() - start
    }),
  )
    .flat()
    .sort((a, b) => a - b)

  console.log(
    `Median recount: ${times[times.length >> 1]!.toFixed(2)} ms over ${times.length} recounts` +
      ` of ${crashes.codes.length} groups at ${crashes.latitudes.length} Locations.`,
  )
})

test('picks the Default view standout facts for the current Edition', async () => {
  const names = await readNames(new Uint8Array(await read('names.json.gz')).buffer, crashes)
  const facts = Object.entries(names.standout ?? {}).flatMap(([id, fact]) =>
    fact ? [[Number(id), fact] as const] : [],
  )
  expect(facts).toHaveLength(1_479)
  const examples = [
    ['Highway 1 at 264 St', 'Langley', 2_081, 'heavy-vehicle', 13, 7],
    ['Highway 1 at Port Mann Bridge', 'Surrey', 819, 'overnight', 7, 4],
    ['E Broadway and Commercial Dr', 'Vancouver', 381, 'pedestrian', 8, 3],
    ['Mission Rd and Commonage Rd', 'Vernon', 20, 'animal', 40, 5],
    ['900–1000 Beach Ave', 'Vancouver', 11, 'cyclist', 45, 3],
  ]
  for (const example of examples) {
    const [name, municipality, total] = example
    const results = facts.flatMap(([location, [kind, count, crashes, rest]]) => {
      if (
        crashes !== total ||
        names.municipalities[names.municipalityId[location]!] !== municipality
      )
        return []
      if (locationName(names, location) !== name) return []
      return [
        [
          name,
          municipality,
          crashes,
          kind,
          Math.round((100 * count) / crashes),
          Math.round(100 * rest),
        ],
      ]
    })
    expect(results, String(name)).toEqual([example])
  }
})

test('counts morning Crashes at Port Mann Bridge and across the rest of Surrey', async () => {
  const names = await readNames(new Uint8Array(await read('names.json.gz')).buffer, crashes)
  const location = findLocation({ latitude: 49.211315, longitude: -122.808608 }, crashes)!
  const surrey = names.municipalityId[location]!
  const share = (filters: FilterState) => {
    const { perLocation } = count(filters)
    return [
      perLocation[location],
      perLocation.reduce(
        (rest, n, i) => (i !== location && names.municipalityId[i] === surrey ? rest + n : rest),
        0,
      ),
    ]
  }
  expect(share(DEFAULT_FILTERS)).toEqual([819, 86_846])
  expect(share({ ...DEFAULT_FILTERS, times: ['morning'] })).toEqual([371, 23_518])
})

test('finds Places in the real data', async () => {
  const names = await readNames(new Uint8Array(await read('names.json.gz')).buffer, crashes)
  const start = performance.now()
  const index = buildSearchIndex(crashes, names)
  const indexing = performance.now() - start
  const search = createSearch(index, years)
  const vancouver: Point = [-123.12, 49.28]
  const nanaimo: Point = [-123.94, 49.17]
  const vancouverView: Bounds = [-123.25, 49.2, -123.02, 49.3]
  const georgia = { kind: 'street', municipality: 'Vancouver', streets: ['W Georgia St'] }
  const main = {
    kind: 'intersection',
    municipality: 'Vancouver',
    streets: ['E Hastings St', 'Main St'],
  }
  const langley = {
    kind: 'intersection',
    municipality: 'Langley',
    name: 'Highway 1 at 264 St',
    streets: ['264 St', 'Trans-Canada Hwy'],
  }
  const mainBlock = {
    address: 'exact',
    block: [1100, 1442, 'even'],
    kind: 'block',
    municipality: 'Vancouver',
    streets: ['Main St'],
  }
  const cases = [
    {
      place: {
        alsoStreet: 'E 7th Ave',
        kind: 'intersection',
        municipality: 'Vancouver',
        name: 'Main St and Kingsway',
        streets: ['E 7th Ave', 'Kingsway', 'Main St'],
      },
      query: 'Main and E 7th Ave, Vancouver',
    },
    {
      place: {
        kind: 'intersection',
        municipality: 'Vancouver',
        name: 'Main St and Kingsway',
      },
      query: 'Main St and Kingsway, Vancouver',
    },
    {
      place: { kind: 'intersection', name: 'Arthur Dr, Deltaport Way and 53 St' },
      query: 'Arthur Dr, Deltaport Way and 53 St, Delta',
    },
    { place: main, query: 'main and hastings', view: vancouver },
    { place: main, query: 'hastings and main', view: vancouver },
    {
      place: {
        kind: 'intersection',
        municipality: 'Vancouver',
        name: 'Knight St and SE Marine Dr',
        streets: ['Knight St', 'SE Marine Dr'],
      },
      query: 'Knight St & SE Marine Dr',
    },
    {
      place: {
        kind: 'intersection',
        municipality: 'Vancouver',
        streets: ['Commercial Dr', 'E Broadway'],
      },
      query: 'commercial and broadway',
    },
    {
      place: { kind: 'intersection', name: 'Highway 91 at Cliveden Ave' },
      query: 'Highway 91 and Cliveden Ave, Delta',
    },
    {
      place: { kind: 'intersection', name: 'Highway 1 at Mt Lehman Rd' },
      query: 'Highway 1 at Mt Lehman Rd, Abbotsford',
    },
    {
      place: { kind: 'intersection', name: 'King George Blvd and 88 Ave' },
      query: 'King George Blvd and 88 Ave, Surrey',
    },
    {
      place: { kind: 'intersection', name: 'Highway 91 at Nordel Way' },
      query: 'Highway 91 and Nordel Way, Delta',
    },
    {
      place: {
        kind: 'intersection',
        location: 91605,
        municipality: 'West Vancouver',
        streets: ['Keith Rd', 'Trans-Canada Hwy'],
      },
      query: 'Keith Rd & Trans-Canada Hwy, West Vancouver',
    },
    {
      place: {
        kind: 'intersection',
        location: 33968,
        municipality: 'Mission',
        streets: ['Horne St', 'Horne St Offramp'],
      },
      query: 'Horne St Offramp & Horne St, Mission',
    },
    { place: langley, query: '264 st and highway 1' },
    { place: langley, query: '264 st and hwy 1' },
    { place: langley, query: 'Highway 1 and 264 Street, Langley' },
    {
      outsideMunicipality: true,
      place: {
        kind: 'intersection',
        municipality: 'Saanich',
        streets: ['Douglas St', 'McKenzie Ave'],
      },
      query: 'douglas and mckenzie victoria',
    },
    {
      place: {
        kind: 'intersection',
        municipality: 'Saanich',
        streets: ['Douglas St', 'McKenzie Ave'],
      },
      query: 'douglas and mckenzie saanich',
    },
    {
      place: {
        address: 'exact',
        block: [1728, 1799, 'all'],
        kind: 'block',
        municipality: 'Vancouver',
        streets: ['E 28th Ave'],
      },
      query: '1750 E 28th Ave, Vancouver',
    },
    {
      place: {
        address: 'exact',
        block: [726, 773, 'all'],
        kind: 'block',
        municipality: 'Vancouver',
        streets: ['E 28th Ave'],
      },
      query: '750 east 28th avenue vancouver',
    },
    {
      place: {
        address: 'exact',
        block: [8300, 8599, 'all'],
        kind: 'block',
        municipality: 'Vancouver',
        streets: ['Main St'],
      },
      query: '8500 main st vancouver',
    },
    {
      place: {
        address: 'exact',
        block: [9450, 9467, 'all'],
        kind: 'block',
        municipality: 'Chilliwack',
        streets: ['Robson St'],
      },
      query: '9450 robson st chilliwack',
    },
    {
      place: { kind: 'street', municipality: 'Vancouver', streets: ['Robson St'] },
      query: 'Robson St',
      view: vancouver,
    },
    {
      place: { kind: 'street', municipality: 'Nanaimo', streets: ['Robson St'] },
      query: 'Robson St',
      view: nanaimo,
    },
    {
      place: { kind: 'named', municipality: 'Vancouver', streets: ['Lions Gate Bridge'] },
      query: 'lions gate bridge',
    },
    { place: { kind: 'named', municipality: 'Sparwood', streets: ['Hwy 43'] }, query: 'Hwy 43' },
    {
      place: {
        address: 'nearest',
        block: [3598, 3671, 'all'],
        kind: 'block',
        municipality: 'Vancouver',
        streets: ['E 28th Ave'],
      },
      query: '3700 E 28th Ave, Vancouver',
    },
    {
      place: {
        address: 'whole-street',
        kind: 'street',
        municipality: 'Vancouver',
        streets: ['E 28th Ave'],
      },
      query: '3900 E 28th Ave, Vancouver',
    },
    {
      place: {
        address: 'nearest',
        block: [9450, 9467, 'all'],
        kind: 'block',
        municipality: 'Chilliwack',
        streets: ['Robson St'],
      },
      query: '9400 Robson St, Chilliwack',
    },
    { place: { kind: 'municipality', municipality: 'Kelowna' }, query: 'kelowna' },
    { place: { kind: 'municipality', municipality: '100 Mile House' }, query: '100 mile house' },
    { place: { kind: 'municipality', municipality: "Lax Kw'alaams" }, query: 'lax kwalaams' },
    {
      place: { kind: 'street', municipality: 'Vancouver', streets: ['Commercial Dr'] },
      query: 'comercial drive',
    },
    {
      place: {
        address: 'exact',
        block: [800, 899, 'all'],
        kind: 'block',
        municipality: 'Vancouver',
        streets: ['Robson St'],
      },
      query: '800 robson',
      view: vancouverView,
    },
    {
      place: {
        address: 'exact',
        block: [1200, 1299, 'all'],
        kind: 'block',
        municipality: 'Vancouver',
        streets: ['Victoria Dr'],
      },
      query: '1200 victoria',
      view: vancouverView,
    },
    {
      place: {
        address: 'whole-street',
        kind: 'street',
        municipality: 'Vancouver',
        streets: ['Burnaby St'],
      },
      query: '500 burnaby st',
      view: vancouverView,
    },
    {
      place: { kind: 'named', municipality: 'Vancouver', streets: ['Cambie St Bridge'] },
      query: 'cambie bridge',
      view: vancouverView,
    },
    { outcome: 'no-match', query: 'robson and main', view: vancouverView },
    { outcome: 'no-match', query: 'main and richmond', view: vancouverView },
    { place: georgia, query: 'georgia st', view: vancouverView },
    { place: georgia, query: 'georgia st' },
    {
      place: { kind: 'street', municipality: 'Vancouver', streets: ['W Broadway'] },
      query: 'broadway',
      view: vancouverView,
    },
    {
      place: { kind: 'street', municipality: 'Vancouver', streets: ['SW Marine Dr'] },
      query: 'marine dr',
      view: vancouverView,
    },
    {
      place: { kind: 'street', municipality: 'Richmond', streets: ['Hwy 99'] },
      query: 'highway 99',
      view: vancouverView,
    },
    {
      place: { kind: 'municipality', municipality: 'Whistler' },
      query: 'whistler',
      view: vancouverView,
    },
    {
      place: { kind: 'municipality', municipality: 'Victoria' },
      query: 'victoria',
      view: vancouverView,
    },
    {
      place: { kind: 'municipality', municipality: 'North Vancouver' },
      query: 'north van',
      view: vancouverView,
    },
    {
      place: { kind: 'municipality', municipality: 'New Westminster' },
      query: 'new west',
      view: vancouverView,
    },
    {
      place: { kind: 'street', municipality: 'Richmond', streets: ['No 3 Rd'] },
      query: 'number 3 road',
      view: vancouverView,
    },
    {
      place: {
        kind: 'intersection',
        municipality: 'Vancouver',
        streets: ['Granville St', 'W 41st Ave'],
      },
      query: '41st and granville',
      view: vancouverView,
    },
    { outcome: 'postal-code', query: 'v6b', view: vancouverView },
    {
      place: { kind: 'intersection', municipality: 'Delta', streets: ['120 St', '88 Ave'] },
      query: 'scott road and 88',
      view: [-122.93, 49.05, -122.67, 49.22] as Bounds,
    },
    {
      place: { kind: 'street', municipality: 'Saanich', streets: ['Patricia Bay Hwy'] },
      query: 'pat bay highway',
      view: [-123.43, 48.4, -123.3, 48.49] as Bounds,
    },
    {
      place: { kind: 'intersection', municipality: 'Kelowna', streets: ['Gordon Dr', 'KLO Rd'] },
      query: 'gordon and k l o',
      view: [-119.55, 49.83, -119.36, 49.96] as Bounds,
    },
    {
      place: {
        kind: 'intersection',
        municipality: 'Kelowna',
        streets: ['Cooper Rd', 'Harvey Ave'],
      },
      query: 'highway 97 and cooper',
      view: [-119.55, 49.83, -119.36, 49.96] as Bounds,
    },
    ...[
      '1234 Main St, Vancouver, BC V6A 1A1, Canada',
      '1234 Main St, Vancouver, BC',
      '201-1234 Main St',
      '#201 1234 Main St Vancouver',
      '1234a main st',
    ].map((query) => ({ place: mainBlock, query, view: vancouverView })),
    {
      place: {
        address: 'exact',
        block: [4500, 4555, 'all'],
        kind: 'block',
        municipality: 'Burnaby',
        streets: ['Kingsway'],
      },
      query: '4500 kingsway, burnaby, bc v5h 2a9',
      view: vancouverView,
    },
    { place: main, query: 'main and hastings vancouver bc', view: vancouverView },
    { place: main, query: 'main and hastings, van', view: vancouverView },
    {
      place: { kind: 'street', municipality: 'Nanaimo', streets: ['Robson St'] },
      query: 'robson st, nanaimo, british columbia',
      view: vancouverView,
    },
    {
      place: { kind: 'street', municipality: 'Victoria', streets: ['BC Parliament Grounds'] },
      query: 'BC Parliament Grounds',
      view: vancouverView,
    },
    {
      place: { kind: 'named', municipality: 'Vancouver', streets: ['Lions Gate Bridge'] },
      query: 'lions gate',
      view: vancouverView,
    },
    {
      place: { kind: 'named', municipality: 'Vancouver', streets: ['Lions Gate Bridge'] },
      query: 'lions gate',
    },
    {
      place: { kind: 'intersection', municipality: 'Vancouver' },
      query: 'main and',
      view: vancouverView,
    },
    {
      place: {
        address: 'exact',
        kind: 'block',
        municipality: 'Vancouver',
        streets: ['E 28th Ave'],
      },
      query: '1750 e 28th a',
      view: vancouverView,
    },
    { place: { kind: 'municipality', municipality: 'Salmon Arm' }, query: 'salmon a' },
    {
      place: { address: 'exact', kind: 'block', municipality: 'Vancouver', streets: ['Main St'] },
      query: 'Suite 300, 1234 Main St, Vancouver, BC V6A 1A1',
    },
    {
      place: { kind: 'block', municipality: 'Surrey', streets: ['120 St'] },
      query: 'Unit 5 - 7350 120 St, Surrey, BC',
    },
    { outcome: 'postal-code', query: 'v6a 1a', view: vancouverView },
    { outcome: 'postal-code', query: 'V6A 1A1, B.C., Canada', view: vancouverView },
    { outcome: 'no-match', query: Array(200).fill('main').join(' '), view: vancouverView },
    { outcome: 'no-match', query: Array(200).fill('main').join(' and '), view: vancouverView },
    { outcome: 'postal-code', query: 'V5K 0A1' },
    { outcome: 'no-match', query: 'zzqxxy nonexistent place' },
  ]

  const results = cases.map(({ query, view }) => {
    const start = performance.now()
    const result = searchPlaces(index, query, view)
    const ms = performance.now() - start
    const combinedStart = performance.now()
    const combined = search(query, view)
    const combinedMs = performance.now() - combinedStart
    const top = result.kind === 'matches' ? result.places[0] : undefined
    const name = top && 'name' in top ? top.name : top?.kind === 'street' ? top.streets[0] : ''
    const municipality =
      top &&
      ('alsoStreet' in top && top.alsoStreet
        ? fill(words.search.also_street, { municipality: top.municipality, street: top.alsoStreet })
        : top.municipality)
    const address = top?.kind === 'block' && top.address === 'nearest' ? 'Nearest Block: ' : ''
    const wholeStreet =
      top?.kind === 'street' && top.address === 'whole-street' ? ', whole street' : ''
    return {
      combined,
      combinedMs,
      label: !top
        ? result.kind
        : name
          ? `${address}${name}${wholeStreet} (${municipality})`
          : top.municipality,
      ms,
      result,
      top,
    }
  })

  const ordinal = results[cases.findIndex(({ query }) => query === '41st and granville')]!.result
  expect(
    ordinal.kind === 'matches' && ordinal.places.every(({ kind }) => kind === 'intersection'),
  ).toBe(true)

  const times = results.map(({ ms }) => ms).sort((a, b) => a - b)
  const combinedTimes = results.map(({ combinedMs }) => combinedMs).sort((a, b) => a - b)
  console.log(
    `Indexed ${crashes.latitudes.length} Locations in ${indexing.toFixed(2)} ms. ` +
      `Place search median ${times[times.length >> 1]!.toFixed(2)} ms, max ${times.at(-1)!.toFixed(2)} ms. ` +
      `Combined search median ${combinedTimes[combinedTimes.length >> 1]!.toFixed(2)} ms, ` +
      `max ${combinedTimes.at(-1)!.toFixed(2)} ms over ${cases.length} Place searches.`,
  )
  console.table(
    cases.map(({ query, view }, i) => ({
      combinedMs: results[i]!.combinedMs.toFixed(2),
      ms: results[i]!.ms.toFixed(2),
      place: results[i]!.label,
      query: query.length > 65 ? query.slice(0, 62) + '…' : query,
      view:
        view === vancouver || view === vancouverView
          ? 'Vancouver'
          : view === nanaimo
            ? 'Nanaimo'
            : '',
    })),
  )

  cases.forEach(({ outcome, outsideMunicipality, place, query }, i) => {
    const { combined, result, top } = results[i]!
    if (result.kind === 'no-match') expect(combined.kind, query).toBe('no-match')
    else expect(combined, query).toEqual(result)
    if (place) {
      expect(result.kind === 'matches' && result.outsideMunicipality, query).toBe(
        outsideMunicipality,
      )
      const { streets, ...details } = place
      expect(top, query).toMatchObject({
        ...details,
        ...(streets && { streets: expect.arrayContaining(streets) }),
      })
    } else {
      expect(result.kind, query).toBe(outcome)
    }
  })
})

test('reads the Highlights and other typed searches on the real data', async () => {
  const names = await readNames(new Uint8Array(await read('names.json.gz')).buffer, crashes)
  const index = buildSearchIndex(crashes, names)
  const search = createSearch(index, years)
  for (const { filters, target, title } of highlights) {
    const result = search(title)
    expect(result.kind, title).toBe('typed')
    if (result.kind !== 'typed') continue
    const { first } = result
    expect(first.ignored, title).toEqual([])
    expect(sameFilters(first.filters, { ...DEFAULT_FILTERS, ...filters }), title).toBe(true)
    if (target.kind === 'area') {
      expect(first.target, title).toEqual({
        bounds: target.bounds.map((value) => value / 1e6),
        kind: 'area',
      })
    } else {
      expect(first.target?.kind, title).toBe('location')
      if (first.target?.kind !== 'location') continue
      expect(crashes.latitudes[first.target.location], title).toBe(target.latitude)
      expect(crashes.longitudes[first.target.location], title).toBe(target.longitude)
    }
  }

  for (const [query, expected] of [
    ['bikes', { involved: ['cyclist'] }],
    ['trucks', { involved: ['heavy-vehicle'] }],
    ['deer', { involved: ['animal'] }],
    ['walking', { involved: ['pedestrian'] }],
    ['after 10pm', { times: ['evening'] }],
    ['6 pm to 6 am', { times: ['overnight', 'evening'] }],
  ] as const) {
    expect(search(query), query).toMatchObject({
      first: { filters: expected, ignored: [] },
      kind: 'typed',
    })
  }
  expect(search('rush hour crashes')).toMatchObject({
    ignored: ['rush', 'hour'],
    kind: 'no-match',
  })
  expect(search('cyclist crashes in Kelowna 2020')).toMatchObject({
    first: { filters: { years: [] }, ignored: ['2020'], place: { municipality: 'Kelowna' } },
  })
  expect(search('cyclist crashes in North Vancouver 2023')).toMatchObject({
    first: { filters: { years: [2023] }, place: { municipality: 'North Vancouver' } },
  })
  for (const query of ['2021 Main St', '152 St']) {
    const places = searchPlaces(index, query)
    expect(places.kind, query).toBe('matches')
    expect(search(query), query).toEqual(places)
  }
  expect(search('cyclist crashes at main and hastings 2024')).toMatchObject({
    first: {
      filters: { involved: ['cyclist'], years: [2024] },
      ignored: [],
      place: { kind: 'intersection', name: 'Main St and E Hastings St' },
    },
  })
  expect(search('xyzzy sempiternal')).toEqual({
    ignored: ['xyzzy', 'sempiternal'],
    kind: 'no-match',
  })
  const query = 'cyclist crashes in kelowna 2023'
  for (let i = 0; i <= query.length; i++) {
    const prefix = query.slice(0, i)
    const result = search(prefix)
    if (i >= 'cyclist'.length) expect(result.kind, prefix).toBe('typed')
    if (result.kind === 'typed') {
      expect(result.first.filters.involved, prefix).toEqual(['cyclist'])
      expect(result.first.filters.years, prefix).toEqual(i === query.length ? [2023] : [])
      if (i >= 'cyclist crashes in kelowna'.length) {
        expect(result.first.place, prefix).toMatchObject({ municipality: 'Kelowna' })
      }
    }
  }
})

describe('typed searches', () => {
  let index: SearchIndex
  let search: ReturnType<typeof createSearch>

  beforeAll(async () => {
    const names = await readNames(new Uint8Array(await read('names.json.gz')).buffer, crashes)
    index = buildSearchIndex(crashes, names)
    search = createSearch(index, years)
  })

  const top = (result: SearchResult) =>
    result.kind === 'matches'
      ? result.places[0]
      : result.kind === 'typed'
        ? result.first.place
        : undefined
  // What the map would be on, whichever way the search was read.
  const at = (query: string) => {
    const place = top(search(query))
    if (!place) return
    if ('location' in place) return `${place.municipality}: ${place.name}`
    return place.kind === 'street'
      ? `${place.municipality}: ${place.streets[0]}`
      : place.municipality
  }

  // Each query is split where its Place has been typed in full.
  const LONG: [string, string, string][] = [
    [
      'animal crashes in 100 mile house',
      ' overnight 2022 to 2023 in the morning',
      '100 Mile House',
    ],
    ['single vehicle crashes in hope', ' 2022 to 2023 in the afternoon', 'Hope'],
    ['most crashes in north vancouver', ' between 3 and 6', 'North Vancouver'],
    ['most pedestrian crashes in bc', ' 2021 to 2025 at night', ''],
    [
      'fatal pedestrian crashes at main and hastings',
      ' 2023 from 6 pm to 6 am including parking',
      'Vancouver: Main St and E Hastings St',
    ],
    [
      'cyclist crashes in Kelowna',
      ' 2023 in the evening head on injury or death last year',
      'Kelowna',
    ],
    [
      'crashes at knight & 41st',
      ' since 2023 with heavy vehicles and motorcycles',
      'Vancouver: E 41st Ave and Knight St',
    ],
    ['kelowna', ' at night cyclist crashes single vehicle after 10pm before 2025', 'Kelowna'],
    ['fatal crashes in surrey', ' t bone side swipe rear end on foot this year', 'Surrey'],
    [
      'deer crashes in prince george',
      ' tonight 2023-2021 parked car british columbia',
      'Prince George',
    ],
  ]

  test('keep their Place while the words after it are typed', () => {
    const times: number[] = []
    for (const [start, rest, expected] of LONG) {
      const query = start + rest
      for (let end = 1; end <= query.length; end++) {
        const prefix = query.slice(0, end)
        const began = performance.now()
        search(prefix)
        times.push(performance.now() - began)
        if (end >= start.length) expect(at(prefix) ?? '', prefix).toBe(expected)
      }
    }
    times.sort((a, b) => a - b)
    console.log(
      `Typing ${LONG.length} long searches: ${times.length} keystrokes, median ` +
        `${times[times.length >> 1]!.toFixed(2)} ms, 99th percentile ` +
        `${times[Math.floor(times.length * 0.99)]!.toFixed(2)} ms, max ${times.at(-1)!.toFixed(2)} ms.`,
    )
    expect(times.at(-1)).toBeLessThan(50)
  }, 60_000)

  test.each([
    'cyclist c',
    'cyclist cra',
    'fatal pe',
    'most pedestrian crashes in bc 2',
    'most pedestrian crashes in bc 20',
    'most pedestrian crashes in bc 202',
  ])('reads %s without a Place', (query) => {
    expect(search(query).kind).toBe('typed')
    expect(at(query)).toBeUndefined()
  })

  test('find an intersection when only crash words come with it', () => {
    for (const [query, streets] of [
      ['crashes at main and hastings', ['E Hastings St', 'Main St']],
      ['crashes at knight & 41st', ['E 41st Ave', 'Knight St']],
      ['crashes at 152 and 88', ['152 St', '88 Ave']],
    ] as const) {
      expect(search(query), query).toMatchObject({
        first: { ignored: [], target: { kind: 'location' } },
      })
      expect(top(search(query)), query).toMatchObject({
        streets: expect.arrayContaining([...streets]),
      })
    }
  })

  test('still suggest a crossing street after "and" or "at"', () => {
    for (const query of ['main st and', 'main st at', 'robson st at', 'kingsway and', 'main and']) {
      expect(search(query), query).toEqual(searchPlaces(index, query))
    }
  })

  test('keep a house number before a street typed without its type', () => {
    expect(top(search('crashes at 1750 e 28th'))).toMatchObject({
      address: 'exact',
      block: [1728, 1799, 'all'],
    })
  })

  test.each([
    ['dangerous crashes in surrey', 'Surrey', ['dangerous']],
    ['most dangerous intersection in surrey', 'Surrey', ['dangerous']],
    ['bad crashes in vancouver', 'Vancouver', ['bad']],
    ['scary crashes in victoria', 'Victoria', ['scary']],
  ])('show the Municipality for %s', (query, municipality, ignored) => {
    expect(search(query)).toMatchObject({ first: { ignored, place: { municipality } } })
    expect(top(search(query))).toMatchObject(
      query.startsWith('most') ? { kind: expect.any(String) } : { kind: 'municipality' },
    )
  })

  test('do not guess another town for a Municipality that is only half typed or shortened', () => {
    for (const query of ['dangerous crashes in surre', 'dangerous crashes in north van']) {
      expect(at(query), query).toBeUndefined()
    }
  })

  test('still offer the closest matches outside the Municipality named', () => {
    expect(search('cyclist crashes at douglas and mckenzie victoria')).toMatchObject({
      first: { ignored: [], place: { municipality: 'Saanich' } },
      outsideMunicipality: true,
    })
  })

  test('read car, vehicle, traffic and driver as crash words', () => {
    for (const word of ['car', 'cars', 'vehicle', 'vehicles', 'traffic', 'driver', 'drivers']) {
      for (const query of [`${word} crashes in surrey`, `surrey ${word}`, `surrey ${word} `]) {
        expect(at(query), query).toBe('Surrey')
      }
    }
    expect(search('Car-Lin Lane')).toEqual(searchPlaces(index, 'Car-Lin Lane'))
  })

  test.each([
    'rear e',
    'single v',
    'heavy v',
    'heavy veh',
    'parking l',
    'side i',
    'on f',
    't bo',
    'british c',
    'late n',
    'include p',
    'parked c',
    'one c',
  ])('wait for the rest of %s', (query) => {
    expect(search(query)).toEqual({ kind: 'empty' })
  })

  test('give Place search a half-typed filter phrase that also starts a name', () => {
    expect(search('head o')).toEqual(searchPlaces(index, 'head o'))
  })

  test('read "parking lot" as a filter, not the street of that name', () => {
    expect(search('parking lot')).toMatchObject({ first: { filters: { includeParking: true } } })
    expect(search('parking lot crashes in surrey')).toMatchObject({
      first: { filters: { includeParking: true }, place: { municipality: 'Surrey' } },
    })
  })

  test.each([
    'Bear Creek',
    'Deer Lake',
    'Black Bear',
    'Evening Ridge',
    'Elk View',
    'No 3',
    'No 5',
    'Industrial No 2',
    'Truck Rd',
    'Walking Stick',
    'Johnny Bear',
    'Mule Deer',
  ])('keep the street typed as %s', (query) => {
    expect(search(query)).toEqual(searchPlaces(index, query))
    expect(search(`cyclist crashes on ${query}`)).toMatchObject({
      first: { filters: { involved: ['cyclist'], times: [] }, ignored: [] },
    })
    expect(at(`cyclist crashes on ${query}`)).toBeDefined()
  })

  test('join "Morning Star" into the street it names', () => {
    expect(search('Morning Star')).toEqual(searchPlaces(index, 'Morningstar'))
  })

  test('keep a lone filter word, or one before a town, a filter', () => {
    for (const query of ['bear', 'truck', 'morning', 'deer kelowna', 'bear mission']) {
      expect(search(query).kind, query).toBe('typed')
    }
    expect(at('deer kelowna')).toBe('Kelowna')
    expect(at('bear mission')).toBe('Mission')
  })

  test('read night, open years, reversed years, postal codes and the province', () => {
    for (const query of ['night', 'at night', 'late night crashes', 'tonight']) {
      expect(search(query), query).toMatchObject({
        first: { filters: { times: ['overnight', 'evening'] } },
      })
    }
    for (const [query, chosen] of [
      ['since 2023', [2023, 2024, 2025]],
      ['after 2023', [2024, 2025]],
      ['before 2023', [2021, 2022]],
      ['from 2023', [2023, 2024, 2025]],
      ['2023-2021', [2021, 2022, 2023]],
    ] as const) {
      expect(search(query), query).toMatchObject({ first: { filters: { years: chosen } } })
    }
    expect(at('cyclist crashes in kelowna last year')).toBe('Kelowna')
    for (const query of ['cyclist crashes V5K 1A1', 'V8W fatal', 'V5K 1A1']) {
      expect(search(query), query).toEqual({ kind: 'postal-code' })
    }
    expect(search('province')).toEqual(search('the province'))
    expect(search('province')).toMatchObject({ first: { province: true } })
  })

  test('leave every Municipality and street with a filter word in its name to Place search', () => {
    const word =
      /\b(animals?|wildlife|deer|moose|elk|bear|cycling|bikes?|bicycle|semi|trucks?|cars?|vehicles?|traffic|drivers?|walking|foot|afternoon|evening|morning|overnight|nights?|tonight|head|rear|side|single|one|unclear|other|fatal|deadly|killed|hurt|death|injury|parking|parked|province|bc|no|not|without|most|crash|since|after|before|last|this)\b/i
    const spellings = new Set<string>()
    for (const name of index.names.municipalities) if (word.test(name)) spellings.add(name)
    for (const [id, name] of index.names.streets.entries()) {
      if (!index.searchableStreets[id] || !word.test(name)) continue
      spellings.add(name)
      // Without its type it must still be more than a bare filter word.
      const untyped = streetWords(nameWords(name)).filter((part) => !part.startsWith(':'))
      if (untyped.length > 1) spellings.add(untyped.join(' '))
    }

    const differing: string[] = []
    for (const query of spellings) {
      const places = searchPlaces(index, query)
      if (places.kind !== 'matches') continue
      if (JSON.stringify(search(query)) !== JSON.stringify(places)) differing.push(query)
    }
    console.log(`Compared ${spellings.size} names holding a filter word.`)
    expect(differing).toEqual([])
  }, 60_000)
})

test('Locations reopen from their own coordinates', () => {
  // Each one is compared with every other, so a spread of them is enough.
  for (let i = 0; i < crashes.latitudes.length; i += 200) {
    const location = {
      latitude: crashes.latitudes[i]! / 1e6,
      longitude: crashes.longitudes[i]! / 1e6,
    }
    const query = writeView({ filters: DEFAULT_FILTERS, location })
    const found = findLocation(readView(query, []).location!, crashes)!
    if (
      crashes.latitudes[found] !== crashes.latitudes[i] ||
      crashes.longitudes[found] !== crashes.longitudes[i]
    ) {
      throw new Error(`Location ${i} did not reopen from ${query}.`)
    }
  }
})

test('Frost adjusts to the Default view and Cyclist', () => {
  expect(scaleTop(count(DEFAULT_FILTERS).perLocation)).toBe(500)
  expect(scaleTop(count({ ...DEFAULT_FILTERS, involved: ['cyclist'] }).perLocation)).toBe(20)
})

test('ranks Locations in their Municipality across the current filters', async () => {
  const names = await readNames(new Uint8Array(await read('names.json.gz')).buffer, crashes)
  const ranked = (patch: Partial<FilterState>) =>
    rankInMunicipalities(count({ ...DEFAULT_FILTERS, ...patch }).perLocation, names)
  const defaults = ranked({})
  expect(defaults.size).toBe(895)
  expect(new Set([...defaults.keys()].map((location) => names.municipalityId[location])).size).toBe(
    158,
  )
  expect(ranked({ involved: ['cyclist'] }).size).toBe(29)
  expect(ranked({ involved: ['pedestrian'] }).size).toBe(28)
})
