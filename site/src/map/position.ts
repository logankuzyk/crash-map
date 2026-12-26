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
  getZoom: () => number
  on: (type: 'movestart', listener: (event: object) => void) => unknown
}

/** Keeps the map's position out of links while it shows where the visitor is. */
export function followPosition(map: MovingMap, fromVisitor = false) {
  let hidden = fromVisitor
  map.on('movestart', (event) => {
    // Only the visitor's own moves and searches take the map somewhere else.
    if ('originalEvent' in event && event.originalEvent) hidden = false
    if ('search' in event) hidden = false
  })
  return {
    /** Call as the map is moved to the visitor. */
    cameFromVisitor: () => void (hidden = true),
    hidden: () => hidden,
    /** The map's position for a link, unless it would give away the visitor's. */
    link() {
      if (hidden) return undefined
      const { lat, lng } = map.getCenter()
      return { latitude: lat, longitude: lng, zoom: map.getZoom() }
    },
  }
}
