// Serves the background map file to `npm run dev` and `npm run preview`. A build never copies it:
// the site loads it from BACKGROUND_MAP_URL, which on the real host is somewhere else.
import { createReadStream, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { pipeline } from 'node:stream'
import type { Plugin } from 'vite'

import { dataDir } from './data-dir.ts'

/** Where the dev and preview servers put the file, and where the site looks unless told otherwise. */
export const BACKGROUND_MAP_PATH = '/background-map/bc.pmtiles'

/** The address the site loads the background map from. */
export function backgroundMapUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.BACKGROUND_MAP_URL || BACKGROUND_MAP_PATH
}

export function backgroundMap(file = join(dataDir(), 'background-map', 'bc.pmtiles')): Plugin {
  const serve = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (new URL(req.url ?? '/', 'http://x').pathname !== BACKGROUND_MAP_PATH) return next()
    sendFile(req, res, file)
  }
  return {
    configurePreviewServer: (server) => void server.middlewares.use(serve),
    configureServer: (server) => void server.middlewares.use(serve),
    name: 'background-map',
  }
}

/** Sends the file, or the one range of it asked for. The map reads it a few kilobytes at a time. */
export function sendFile(req: IncomingMessage, res: ServerResponse, file: string): void {
  let size: number
  let modified: Date
  try {
    ;({ mtime: modified, size } = statSync(file))
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end(`No background map at ${file}.`)
    return
  }
  const headers = {
    'accept-ranges': 'bytes',
    'content-type': 'application/octet-stream',
    etag: `"${size.toString(36)}-${modified.getTime().toString(36)}"`,
  }
  const range = readRange(req.headers.range, size)
  if (range === 'unsatisfiable') {
    res.writeHead(416, { ...headers, 'content-range': `bytes */${size}` }).end()
    return
  }
  const [start, end] = range ?? [0, size - 1]
  res.writeHead(range ? 206 : 200, {
    ...headers,
    'content-length': end - start + 1,
    ...(range && { 'content-range': `bytes ${start}-${end}/${size}` }),
  })
  if (req.method === 'HEAD' || size === 0) {
    res.end()
    return
  }
  // Closes the file if the browser hangs up, and ends the response if the read fails.
  pipeline(createReadStream(file, { end, start }), res, () => {})
}

/** The first and last byte asked for. A header this can't read is ignored, as HTTP allows. */
function readRange(
  header: string | undefined,
  size: number,
): 'unsatisfiable' | [number, number] | undefined {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '')
  if (!match || (!match[1] && !match[2])) return undefined
  if (!match[1]) {
    // `bytes=-500` is the last 500 bytes.
    const length = Number(match[2])
    return length && size ? [Math.max(0, size - length), size - 1] : 'unsatisfiable'
  }
  const start = Number(match[1])
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (match[2] && Number(match[2]) < start) return undefined
  return start < size ? [start, end] : 'unsatisfiable'
}
