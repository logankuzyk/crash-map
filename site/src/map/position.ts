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

/** How near the visitor the middle of the map can be before a link leaves it out, in metres. */
const NEAR = 500

/** Keeps the visitor's position out of links. From the button on, a link leaves out the map's
 * position until the visitor takes the map somewhere, and again whenever it is near them: zooming
 * out and back in ends there without them meaning to say where they are. */
export function followPosition(map: MovingMap, opened?: { moved: boolean; visitor: Position }) {
  let visitor = opened?.visitor
  let moved = opened?.moved ?? false
  map.on('movestart', (event) => {
    if (('originalEvent' in event && event.originalEvent) || 'search' in event) moved = true
  })
  // Both middles, because a link holds one and zooming can turn about the other.
  const near = (from: Position) =>
    [map.getCenter(), map.getMiddle()].some((middle) => metres(from, middle) < NEAR)
  return {
    /** Call as the map is moved to the visitor. */
    cameFromVisitor(at: Position) {
      visitor = at
      moved = false
    },
    /** The map's position for a link, unless it would give away the visitor's. */
    link() {
      if (visitor && (!moved || near(visitor))) return undefined
      const { lat, lng } = map.getMiddle()
      return { latitude: lat, longitude: lng, zoom: map.getZoom() }
    },
    /** Whether the map has left the flight to the visitor. */
    moved: () => moved,
  }
}

function metres({ latitude, longitude }: Position, { lat, lng }: { lat: number; lng: number }) {
  const east = (lng - longitude) * Math.cos((latitude * Math.PI) / 180)
  return Math.hypot(east, lat - latitude) * 111_320
}
