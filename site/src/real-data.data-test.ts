// `npm run test:data`: the counts on the real 2021–2025 files, against figures counted
// independently from ICBC's table. Not part of `npm test`, which runs without the data.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeAll, expect, test } from 'vitest'

import { siteDataDir } from '../data-dir'
import { type Count, createCounter } from './count'
import { type Crashes, readCrashes } from './crashes'
import { DEFAULT_FILTERS, type FilterState } from './filters'
import { readView, writeView } from './links'

let crashes: Crashes
let count: (filters: FilterState) => Count
let highlights: {
  filters: Partial<FilterState>
  id: string
  line: string
  target: { kind: 'area' } | { kind: 'location'; latitude: number; longitude: number }
}[]

beforeAll(async () => {
  const read = (file: string) =>
    readFile(join(siteDataDir(), file)).catch((cause) => {
      throw new Error(`No ${file} in ${siteDataDir()}. Run \`uv run build-site-data\` first.`, {
        cause,
      })
    })
  const edition = JSON.parse((await read('edition.json')).toString())
  crashes = await readCrashes(new Uint8Array(await read('crashes.bin.gz')).buffer)
  count = createCounter(crashes, edition.years)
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

    // The number the line is about comes before "of", "across" or "crashes".
    expect(/([\d,]+) (of|across|crashes)/.exec(line)?.[1], id).toBe(
      counted?.toLocaleString('en-CA'),
    )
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

test('Locations reopen from their own coordinates', () => {
  // Each one is compared with every other, so a spread of them is enough.
  for (let i = 0; i < crashes.latitudes.length; i += 200) {
    const location = {
      latitude: crashes.latitudes[i]! / 1e6,
      longitude: crashes.longitudes[i]! / 1e6,
    }
    const query = writeView({ filters: DEFAULT_FILTERS, location })
    const reopened = readView(query, [], crashes).location
    if (reopened?.latitude !== location.latitude || reopened.longitude !== location.longitude) {
      throw new Error(`Location ${i} did not reopen from ${query}.`)
    }
  }
})
