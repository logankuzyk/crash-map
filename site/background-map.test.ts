import { fstatSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer, preview } from 'vite'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { BACKGROUND_MAP_PATH, backgroundMapUrl, sendFile } from './background-map'

const configFile = resolve(import.meta.dirname, '../vite.config.ts')
/** 1,000 bytes, each its own position modulo 256, so any range can be checked. */
const bytes = Uint8Array.from({ length: 1000 }, (_, i) => i % 256)

let dataDir: string
const before = process.env.CRASH_MAP_DATA

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'crash-map-data-'))
  await mkdir(join(dataDir, 'background-map'))
  await writeFile(join(dataDir, 'background-map', 'bc.pmtiles'), bytes)
  process.env.CRASH_MAP_DATA = dataDir
})

afterAll(async () => {
  if (before === undefined) delete process.env.CRASH_MAP_DATA
  else process.env.CRASH_MAP_DATA = before
  await rm(dataDir, { force: true, recursive: true })
})

describe.each([
  [
    'npm run dev',
    () =>
      createServer({ configFile, logLevel: 'silent', mode: 'test', server: { port: 0 } }).then(
        (server) => server.listen(),
      ),
  ],
  [
    'npm run preview',
    () =>
      preview({
        build: { outDir: dataDir },
        configFile,
        logLevel: 'silent',
        mode: 'test',
        preview: { port: 0 },
      }),
  ],
])('%s', (_, start) => {
  let server: Awaited<ReturnType<typeof start>>
  let address: string

  beforeAll(async () => {
    server = await start()
    address = server.resolvedUrls!.local[0]!.replace(/\/$/, '') + BACKGROUND_MAP_PATH
  })

  afterAll(() => server.close())

  const get = (range?: string) => fetch(address, { headers: range ? { range } : {} })

  test('sends a range of the background map', async () => {
    const response = await get('bytes=100-199')

    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 100-199/1000')
    expect(response.headers.get('content-length')).toBe('100')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes.slice(100, 200))
  })

  test('sends a range that runs past the end up to the end', async () => {
    const response = await get('bytes=900-')

    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 900-999/1000')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes.slice(900))
  })

  test('sends the last bytes', async () => {
    const response = await get('bytes=-10')

    expect(response.headers.get('content-range')).toBe('bytes 990-999/1000')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes.slice(990))
  })

  test('refuses a range past the end', async () => {
    const response = await get('bytes=1000-1100')

    expect(response.status).toBe(416)
    expect(response.headers.get('content-range')).toBe('bytes */1000')
  })

  test('sends the whole file without a range', async () => {
    const response = await get()

    expect(response.status).toBe(200)
    expect(response.headers.get('accept-ranges')).toBe('bytes')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes)
  })
})

test('the site loads the map from BACKGROUND_MAP_URL, or the dev server’s copy', () => {
  expect(backgroundMapUrl({ BACKGROUND_MAP_URL: 'https://tiles.example/bc.pmtiles' })).toBe(
    'https://tiles.example/bc.pmtiles',
  )
  expect(backgroundMapUrl({})).toBe('/background-map/bc.pmtiles')
})

describe('sending the file', () => {
  let server: Server
  let file: string

  beforeAll(async () => {
    server = createHttpServer((req, res) => sendFile(req, res, file))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  })

  afterAll(() => new Promise((resolve) => server.close(resolve)))

  const address = () => {
    const { port } = server.address() as { port: number }
    return `http://127.0.0.1:${port}/`
  }
  /** How many of this process's open files are `path`. */
  const opened = (path: string) => {
    const { ino } = statSync(path)
    let count = 0
    for (let fd = 0; fd < 1024; fd++) {
      try {
        if (fstatSync(fd).ino === ino) count++
      } catch {
        // Not open.
      }
    }
    return count
  }

  test('closes the file when the browser hangs up', async () => {
    file = join(dataDir, 'big.pmtiles')
    await writeFile(file, new Uint8Array(64 * 1024 * 1024))
    const abort = new AbortController()

    const response = await fetch(address(), { signal: abort.signal })
    await response.body!.getReader().read()
    expect(opened(file)).toBe(1)
    abort.abort()

    await vi.waitFor(() => expect(opened(file)).toBe(0), { timeout: 2000 })
  })

  test('keeps serving after a read fails', async () => {
    // A folder passes for a file until it is read.
    file = dataDir
    await expect(fetch(address()).then((response) => response.arrayBuffer())).rejects.toThrow()

    file = join(dataDir, 'background-map', 'bc.pmtiles')
    expect((await fetch(address())).status).toBe(200)
  })
})
