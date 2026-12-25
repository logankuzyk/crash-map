// Reads the background map's tiles out of its one PMTiles file.
//
// Outside seven areas the file stops at zoom 12. pmtiles' own protocol answers a tile the file
// leaves out with an empty one, which draws nothing. Its `errorOnMissingTile`, which its authors
// don't recommend, answers with an error instead: MapLibre reports every one as a map error, and
// shows a tile from above only if it has already loaded one, so a jump to street level is blank.
// Instead this answers 404, which a `sparse` source fills by enlarging the nearest tile above.
// Looking a tile up only reads the file's directories, which pmtiles keeps, so a missing tile
// costs no request, and the few tiles enlarged into many are kept here so each is read once.
import { type AddProtocolAction, AJAXError } from 'maplibre-gl'
import { PMTiles } from 'pmtiles'

export const PROTOCOL = 'pmtiles'

/** How many tiles to keep. One screen at street level enlarges a handful. */
const KEPT = 64

interface Tile {
  cacheControl?: string
  data: ArrayBuffer
  expires?: string
}

interface Options {
  /** For tests. */
  open?: (url: string) => PMTiles
  /** Milliseconds a tile must still be wanted before it is read, asked for each tile. MapLibre
   * drops most of the tiles it asks for while the map moves, and one not yet read costs nothing. */
  wait?: () => number
}

/** Handles `pmtiles://` addresses. */
export function tileProtocol({
  open = (url) => new PMTiles(url),
  wait = () => 0,
}: Options = {}): AddProtocolAction {
  const files = new Map<string, PMTiles>()
  const kept = new Map<string, Read>()
  const file = (url: string) => {
    let found = files.get(url)
    if (!found) files.set(url, (found = open(url)))
    return found
  }

  return async ({ type, url }, abortController) => {
    const signal = abortController.signal
    if (type === 'json') {
      const header = await file(url.slice(`${PROTOCOL}://`.length)).getHeader()
      signal.throwIfAborted()
      return {
        data: {
          bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
          maxzoom: header.maxZoom,
          minzoom: header.minZoom,
          tiles: [`${url}/{z}/{x}/{y}`],
        },
      }
    }

    const match = /^pmtiles:\/\/(.+)\/(\d+)\/(\d+)\/(\d+)$/.exec(url)
    if (!match) throw new Error(`Not a tile address: ${url}`)
    const [, address, z, x, y] = match as unknown as [string, string, string, string, string]

    let read = kept.get(url)
    if (read) {
      // Most recently used goes last, so the oldest is first to go.
      kept.delete(url)
    } else {
      const milliseconds = wait()
      read = new Read(async (stop) => {
        if (milliseconds) await delay(milliseconds, stop)
        return file(address).getZxy(Number(z), Number(x), Number(y), stop)
      })
      read.onStop = () => kept.get(url) === read && kept.delete(url)
    }
    kept.set(url, read)
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!)

    const found = await read.for(signal)
    if (!found) throw new AJAXError(404, 'Not Found', url, new Blob())
    // MapLibre may hand the bytes to its worker, so each caller gets a copy of its own.
    return { ...found, data: found.data.slice(0) }
  }
}

/** One tile being read for everyone who asks for it, and stopped once none of them want it. */
class Read {
  onStop?: () => void
  private done = false
  private readonly stop = new AbortController()
  private readonly tile: Promise<Tile | undefined>
  private waiting = 0

  constructor(start: (stop: AbortSignal) => Promise<Tile | undefined>) {
    this.tile = start(this.stop.signal).finally(() => (this.done = true))
    this.tile.catch(() => this.onStop?.())
  }

  /** The tile, unless `signal` gives up on it first. */
  for(signal: AbortSignal): Promise<Tile | undefined> {
    signal.throwIfAborted()
    this.waiting++
    return new Promise((resolve, reject) => {
      let left = false
      const leave = () => {
        if (left) return
        left = true
        signal.removeEventListener('abort', giveUp)
        if (--this.waiting === 0 && !this.done) {
          this.stop.abort()
          this.onStop?.()
        }
      }
      const giveUp = () => {
        leave()
        reject(signal.reason)
      }
      signal.addEventListener('abort', giveUp, { once: true })
      this.tile.then(
        (tile) => (leave(), resolve(tile)),
        (error: unknown) => (leave(), reject(error)),
      )
    })
  }
}

function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds)
    signal.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), {
      once: true,
    })
  })
}
