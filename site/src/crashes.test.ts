import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, expect, test, vi } from 'vitest'

import { loadCrashes, readCrashes } from './crashes'

const packed = bytes(
  await readFile(resolve(import.meta.dirname, '../fixtures/data/crashes.bin.gz')),
)
const unpacked = bytes(gunzipSync(packed))

afterEach(() => vi.unstubAllGlobals())

// Vite's servers send `.gz` with `Content-Encoding: gzip`, so either can arrive.
test.each([
  ['still gzipped', packed],
  ['already unpacked', unpacked],
])('loads the fixture %s', async (_, body) => {
  vi.stubGlobal('fetch', async () => new Response(body))

  const crashes = await loadCrashes('/crashes.bin.gz')

  expect([...crashes.longitudes]).toEqual(Array(12).fill(-123234561))
  expect([...crashes.latitudes]).toEqual([
    49123451, 49123452, 49124900, 49126900, 49128900, 49130900, 49132900, 49134900, 49136900,
    49138900, 49140900, 49142900,
  ])
  expect([...crashes.firstGroup]).toEqual([0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  expect([...crashes.codes]).toEqual([
    0x0700, 0x0700, 0x4321, 0x0448, 0x4070, 0x4091, 0x00b8, 0x08a0, 0x10c1, 0x0009, 0x0030, 0x2051,
    0x0078, 0x0079,
  ])
  expect([...crashes.counts]).toEqual([3, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1])
  expect([...crashes.months]).toEqual([0, 1, 11, 2, 11, 2, 0, 2, 0, 2, 0, 11, 2, 0])
})

test('a file the server does not have is an error', async () => {
  vi.stubGlobal('fetch', async () => new Response('Not found', { status: 404 }))

  await expect(loadCrashes('/crashes.bin.gz')).rejects.toThrow('404')
})

test.each([
  ['cut short while gzipped', packed.slice(0, -12), 'damaged'],
  ['damaged while gzipped', changed(packed, packed.byteLength - 8, 0), 'damaged'],
  ['cut short', unpacked.slice(0, -2), 'cut short'],
  ['shorter than its header', unpacked.slice(0, 10), 'not a crash file'],
  ['some other file', bytes(Buffer.from('<!doctype html><title>Oops</title>')), 'not a crash file'],
  ['of another version', changed(unpacked, 4, 1), 'version 1'],
  // The first Location's group count, 16 + 8 * 12 Locations.
  ['wrong about its groups', changed(unpacked, 112, 11), 'damaged'],
  // The top byte of the first code, after the 12 group counts.
  ['holding a reserved bit', changed(unpacked, 137, 0x80), 'damaged'],
  ['holding an unused Crash type', changed(unpacked, 136, 0xe0), 'damaged'],
  ['holding an invalid month', changed(unpacked, 192, 12), 'damaged'],
])('refuses a file %s', async (_, body, message) => {
  await expect(readCrashes(body)).rejects.toThrow(message)
})

test('refuses the same damage however it arrives', async () => {
  const gzipped = bytes(gzipSync(Buffer.from(changed(unpacked, 4, 1))))

  await expect(readCrashes(gzipped)).rejects.toThrow('version 1')
})

function bytes(buffer: Buffer): ArrayBuffer {
  return new Uint8Array(buffer).buffer
}

function changed(buffer: ArrayBuffer, offset: number, value: number): ArrayBuffer {
  const copy = new Uint8Array(buffer.slice(0))
  copy[offset] = value
  return copy.buffer
}
