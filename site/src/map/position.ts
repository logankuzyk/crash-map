// The visitor's own position. It stays on this device: never put it in the address, a log or
// storage.

export interface Position {
  latitude: number
  longitude: number
}

/** How long the browser has to find a position once allowed, in milliseconds. */
const TIMEOUT = 15_000
/** How long to wait when the permission question is ignored, which some browsers never report. */
const GIVE_UP = 60_000

/** Asks the browser once where the visitor is. */
export async function findPosition(
  geolocation: Pick<Geolocation, 'getCurrentPosition'> | undefined,
): Promise<'failed' | 'outside' | Position> {
  const position = await new Promise<Position | undefined>((resolve) => {
    if (!geolocation) return resolve(undefined)
    // Too late to matter once the browser has answered.
    setTimeout(resolve, GIVE_UP)
    geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      () => resolve(undefined),
      { enableHighAccuracy: true, timeout: TIMEOUT },
    )
  })
  if (!position) return 'failed'
  try {
    // The boundary is only fetched once it's needed.
    const { inBritishColumbia } = await import('./bc')
    return inBritishColumbia(position) ? position : 'outside'
  } catch {
    return 'failed'
  }
}

interface MovingMap {
  getCenter: () => { lat: number; lng: number }
  /** The middle of the part of the map the menu doesn't cover, which is what a link holds. */
  getMiddle: () => { lat: number; lng: number }
  getZoom: () => number
  on: (type: 'movestart', listener: (event: object) => void) => unknown
}

/** How far the middle of the map must be from the visitor before a link may hold it, in metres.
 * Zooming moves the map too, but leaves the visitor in the middle. */
const AWAY = 500

/** Keeps the map's position out of links while it shows where the visitor is. `visitor` is where
 * they are, when the map opens again on them. */
export function followPosition(map: MovingMap, visitor?: Position) {
  let near = visitor
  let moved = false
  map.on('movestart', (event) => {
    // Only the visitor's own moves and searches take the map somewhere else.
    if ('originalEvent' in event && event.originalEvent) moved = true
    if ('search' in event) near = undefined
  })
  // Both middles, so zooming about one of them can't put the visitor's position in a link.
  const away = (from: Position) =>
    [map.getCenter(), map.getMiddle()].every((middle) => metres(from, middle) > AWAY)
  const hidden = () => {
    if (near && moved && away(near)) near = undefined
    return near !== undefined
  }
  return {
    /** Call as the map is moved to the visitor. */
    cameFromVisitor(visitor: Position) {
      near = visitor
      moved = false
    },
    hidden,
    /** The map's position for a link, unless it would give away the visitor's. */
    link() {
      if (hidden()) return undefined
      const { lat, lng } = map.getMiddle()
      return { latitude: lat, longitude: lng, zoom: map.getZoom() }
    },
  }
}

function metres({ latitude, longitude }: Position, { lat, lng }: { lat: number; lng: number }) {
  const east = (lng - longitude) * Math.cos((latitude * Math.PI) / 180)
  return Math.hypot(east, lat - latitude) * 111_320
}
