import type { Map } from 'maplibre-gl'

export const START = 12.8
const END = 14.6

export class Tilt {
  depth = 1
  get byHand() {
    return this.hand !== undefined
  }

  private hand?: { angle: number; rise: number }

  pitch(zoom: number) {
    if (zoom <= START) this.hand = undefined
    const rise = this.rise(zoom)
    if (!this.hand) return 50 * rise
    return this.hand.angle * Math.min(this.depth, rise / this.hand.rise)
  }

  remember(zoom: number, pitch: number) {
    const rise = this.rise(zoom)
    if (rise > 0) this.hand = { angle: pitch, rise }
  }

  rise(zoom: number) {
    const t = Math.min(1, Math.max(0, (zoom - START) / (END - START)))
    return this.depth * t * t * (3 - 2 * t)
  }
}

function reduced() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** `opened` is how the map was left: Flat or not, and the angle if it was set by hand. */
export function followZoom(
  map: Map,
  opened?: { flat: boolean; hand?: { pitch: number; zoom: number } },
) {
  const tilt = new Tilt()
  if (opened) {
    tilt.depth = opened.flat ? 0 : 1
    if (opened.hand) tilt.remember(opened.hand.zoom, opened.hand.pitch)
  }
  let flat = !tilt.depth
  let manual = false
  let animation = 0
  map.setTransformCameraUpdate(({ bearing, pitch, zoom }) => {
    if (!tilt.depth) return { bearing: 0, pitch: tilt.pitch(zoom) }
    // Bring north back up over the last zoom level so the whole province fits.
    const turn = 180 * Math.max(0, zoom - map.getMinZoom())
    return {
      bearing: Math.max(-turn, Math.min(turn, bearing)),
      pitch: manual && zoom > START ? pitch : tilt.pitch(zoom),
    }
  })
  map.on('pitchstart', (event) => {
    manual = !!event.originalEvent
  })
  map.on('pitchend', () => {
    if (manual) tilt.remember(map.getZoom(), map.getPitch())
    manual = false
  })
  map.on('remove', () => cancelAnimationFrame(animation))
  return {
    flatten(to: boolean) {
      flat = to
      cancelAnimationFrame(animation)
      map.stop()
      const start = performance.now()
      const from = tilt.depth
      const bearing = map.getBearing()
      function tick() {
        const t = reduced() ? 1 : Math.min(1, (performance.now() - start) / 600)
        const progress = t * t * (3 - 2 * t)
        tilt.depth = from + ((flat ? 0 : 1) - from) * progress
        map.jumpTo({
          bearing: flat ? bearing * (1 - progress) : bearing,
          pitch: tilt.pitch(map.getZoom()),
        })
        if (t < 1) animation = requestAnimationFrame(tick)
      }
      tick()
    },
    /** The pitch, if it was set by hand and still holds. */
    handPitch() {
      return !flat && tilt.byHand && map.getZoom() > START ? map.getPitch() : undefined
    },
    /** The choice, even while the map is still tilting towards it. */
    isFlat: () => flat,
    north: () => map.easeTo({ bearing: 0, duration: reduced() ? 0 : 400 }),
    /** The angle to save, which is where a tilt still under way would end. */
    pitch() {
      const { depth } = tilt
      tilt.depth = flat ? 0 : 1
      const pitch = depth === tilt.depth ? map.getPitch() : tilt.pitch(map.getZoom())
      tilt.depth = depth
      return pitch
    },
    /** The pitch the map would have at this zoom. */
    pitchAt: (zoom: number) => tilt.pitch(zoom),
    rise: () => tilt.rise(map.getZoom()),
    subscribe(update: () => void) {
      const subscription = map.on('move', update)
      return () => subscription.unsubscribe()
    },
  }
}
