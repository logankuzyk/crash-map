import type { AddProtocolAction } from 'maplibre-gl'
import type { PMTiles } from 'pmtiles'
import { expect, test, vi } from 'vitest'

import { tileProtocol } from './tiles'

const FILE = 'https://tiles.example/bc.pmtiles'

const HEADER = { maxLat: 60, maxLon: -114, maxZoom: 15, minLat: 48, minLon: -139, minZoom: 0 }
const TILES: Record<string, string> = { '12/656/1418': 'zoom 12', '13/1302/2833': 'zoom 13' }

/**
 * A file with one detailed tile at zoom 13 and one plain tile at zoom 12. The first `failures`
 * times it is opened, reading its directories fails, and like pmtiles it keeps that failure.
 */
function fakeFile({ failures = 0 } = {}) {
  const read = vi.fn<(signal?: AbortSignal) => void>()
  const opened = vi.fn()
  let failing = failures
  const open = () => {
    opened()
    const directories =
      failing-- > 0 ? Promise.reject(new Error('Connection reset')) : Promise.resolve(TILES)
    directories.catch(() => {})
    const file = {
      getHeader: async () => (await directories, HEADER),
      getZxy: async (z: number, x: number, y: number, signal?: AbortSignal) => {
        const text = (await directories)[`${z}/${x}/${y}`]
        if (!text) return undefined
        read(signal)
        await new Promise((resolve) => setTimeout(resolve, 5))
        signal?.throwIfAborted()
        return { data: new TextEncoder().encode(text).buffer }
      },
    }
    return file as unknown as PMTiles
  }
  return { open, opened, read }
}

function ask(protocol: AddProtocolAction, path: string, abort = new AbortController()) {
  const type = path ? 'arrayBuffer' : 'json'
  return protocol({ type, url: `pmtiles://${FILE}${path}` }, abort)
}

const text = (result: { data: unknown }) => new TextDecoder().decode(result.data as ArrayBuffer)

test('describes the file as TileJSON', async () => {
  const { data } = await ask(tileProtocol({ open: fakeFile().open }), '')

  expect(data).toEqual({
    bounds: [-139, 48, -114, 60],
    maxzoom: 15,
    minzoom: 0,
    tiles: [`pmtiles://${FILE}/{z}/{x}/{y}`],
  })
})

test('reads a tile the file has', async () => {
  expect(text(await ask(tileProtocol({ open: fakeFile().open }), '/13/1302/2833'))).toBe('zoom 13')
})

test('answers 404 for a tile the file leaves out, so MapLibre enlarges the one above', async () => {
  const file = fakeFile()

  await expect(ask(tileProtocol({ open: file.open }), '/13/1312/2836')).rejects.toMatchObject({
    status: 404,
  })
  expect(file.read).not.toHaveBeenCalled()
})

test('reads a tile enlarged into many only once', async () => {
  const file = fakeFile()
  const protocol = tileProtocol({ open: file.open })

  const results = await Promise.all([1, 2, 3].map(() => ask(protocol, '/12/656/1418')))
  results.push(await ask(protocol, '/12/656/1418'))

  expect(results.map(text)).toEqual(['zoom 12', 'zoom 12', 'zoom 12', 'zoom 12'])
  expect(file.read).toHaveBeenCalledTimes(1)
})

test('stops reading a tile once nobody wants it, and reads it again when asked', async () => {
  const file = fakeFile()
  const protocol = tileProtocol({ open: file.open })
  const abort = new AbortController()

  const dropped = ask(protocol, '/12/656/1418', abort)
  await vi.waitFor(() => expect(file.read).toHaveBeenCalledTimes(1), { interval: 1 })
  abort.abort()

  await expect(dropped).rejects.toThrow()
  expect(file.read.mock.calls[0]![0]!.aborted).toBe(true)
  expect(text(await ask(protocol, '/12/656/1418'))).toBe('zoom 12')
  expect(file.read).toHaveBeenCalledTimes(2)
})

test('keeps reading a tile while someone still wants it', async () => {
  const file = fakeFile()
  const protocol = tileProtocol({ open: file.open })
  const abort = new AbortController()

  const dropped = ask(protocol, '/12/656/1418', abort)
  const kept = ask(protocol, '/12/656/1418')
  abort.abort()

  await expect(dropped).rejects.toThrow()
  expect(text(await kept)).toBe('zoom 12')
  expect(file.read).toHaveBeenCalledTimes(1)
})

test('never reads a tile dropped before its wait is over', async () => {
  const file = fakeFile()
  const protocol = tileProtocol({ open: file.open, wait: () => 50 })
  const abort = new AbortController()

  const dropped = ask(protocol, '/12/656/1418', abort)
  abort.abort()

  await expect(dropped).rejects.toThrow()
  await new Promise((resolve) => setTimeout(resolve, 80))
  expect(file.read).not.toHaveBeenCalled()
})

test('opens the file again after a failed read, so the tile still loads', async () => {
  const file = fakeFile({ failures: 1 })

  expect(text(await ask(tileProtocol({ open: file.open }), '/13/1302/2833'))).toBe('zoom 13')
  expect(file.opened).toHaveBeenCalledTimes(2)
})

test('tries the header again, since MapLibre never asks twice', async () => {
  const file = fakeFile({ failures: 2 })

  const { data } = await ask(tileProtocol({ open: file.open }), '')

  expect(data).toMatchObject({ maxzoom: 15 })
  expect(file.opened).toHaveBeenCalledTimes(3)
})

test('starts clean after giving up, for the next tile or the next map', async () => {
  const file = fakeFile({ failures: 3 })
  const protocol = tileProtocol({ open: file.open })

  await expect(ask(protocol, '/13/1302/2833')).rejects.toThrow('Connection reset')
  expect(text(await ask(protocol, '/13/1302/2833'))).toBe('zoom 13')
  expect(file.opened).toHaveBeenCalledTimes(4)
})

test('keeps the file open when a tile is only dropped', async () => {
  const file = fakeFile()
  const protocol = tileProtocol({ open: file.open })
  const abort = new AbortController()

  const dropped = ask(protocol, '/12/656/1418', abort)
  await vi.waitFor(() => expect(file.read).toHaveBeenCalledTimes(1), { interval: 1 })
  abort.abort()
  await expect(dropped).rejects.toThrow()
  await ask(protocol, '/13/1302/2833')

  expect(file.opened).toHaveBeenCalledTimes(1)
})
