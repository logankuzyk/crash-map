import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { afterEach, expect, test, vi } from 'vitest'

import { readCrashes } from './crashes'
import { loadNames, readNames } from './names'

const fixture = (file: string) => readFile(new URL(`../fixtures/data/${file}`, import.meta.url))
const packed = new Uint8Array(await fixture('names.json.gz')).buffer
const crashes = await readCrashes(new Uint8Array(await fixture('crashes.bin.gz')).buffer)

afterEach(() => vi.unstubAllGlobals())

test.each([packed, new Uint8Array(gunzipSync(packed)).buffer])(
  'loads names that align with the crash file',
  async (body) => {
    vi.stubGlobal('fetch', async () => new Response(body))

    const names = await loadNames('/names.json.gz', crashes)

    expect(names.kind).toHaveLength(12)
    expect(names.kind[0]).toBe('intersection')
  },
)

test('refuses names from a different crash file', async () => {
  const fewerLocations = { ...crashes, latitudes: crashes.latitudes.slice(1) }

  await expect(readNames(packed, fewerLocations)).rejects.toThrow('12')
})
