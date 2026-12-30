import { MercatorCoordinate } from 'maplibre-gl'

import type { Crashes } from '../crashes'
import type { Theme } from '../theme'
import { colour } from './frost'

/** The lights are fully bright this far inside the moving edge. */
export const FULL = 0.72

/** Where the opening starts and ends, in kilometres: at the first and last lights in view. */
export function spreadReach(distance: Float32Array, counts: Uint32Array, visible: Uint32Array) {
  let first = Infinity
  // With no more than one light in view, still spread down the street.
  let last = 0.2
  for (const id of visible) {
    if (!counts[id]) continue
    first = Math.min(first, distance[id]!)
    last = Math.max(last, distance[id]!)
  }
  const end = last / FULL
  return { end, start: Math.max(end * 0.005, first < Infinity ? first : 0) }
}

/** Fixed for the map. Keep the file's indices even for unlit Locations. */
export function locations(
  { latitudes, longitudes }: Pick<Crashes, 'latitudes' | 'longitudes'>,
  origin?: { latitude: number; longitude: number },
) {
  const { latitude, longitude } = origin ?? { latitude: 49.2827, longitude: -123.1187 }
  const east = origin ? 111 * Math.cos((latitude * Math.PI) / 180) : 72.6
  const length = latitudes.length
  const positions = new Float64Array(length * 2)
  const x = new Float64Array(length)
  const y = new Float64Array(length)
  const distance = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    const lon = longitudes[i]! / 1e6
    const lat = latitudes[i]! / 1e6
    positions[2 * i] = lon
    positions[2 * i + 1] = lat
    const point = MercatorCoordinate.fromLngLat([lon, lat])
    x[i] = point.x
    y[i] = point.y
    // Approximate kilometres from the link, or downtown Vancouver.
    distance[i] = Math.hypot((lon - longitude) * east, (lat - latitude) * 111)
  }
  return { distance, positions, x, y }
}
type Locations = ReturnType<typeof locations>

function size(count: number, top: number) {
  return count ? 0.16 + Math.min(1.25, Math.sqrt(count / top)) : 0
}

export function lightData(
  points: Locations,
  counts: Uint32Array,
  top: number,
  theme: Theme = 'dark',
) {
  const radii = new Float32Array(counts.length)
  const colours = new Uint8Array(counts.length * 4)
  const palette = new Map<number, number[]>()
  for (let i = 0; i < counts.length; i++) {
    const n = counts[i]!
    if (!n) continue
    radii[i] = size(n, top)
    if (!palette.has(n)) palette.set(n, colour(n, top, theme))
    colours.set(palette.get(n)!, 4 * i)
  }
  return {
    attributes: {
      getFillColor: { normalized: true, size: 4, value: colours },
      getFilterValue: { size: 1, value: points.distance },
      getPosition: { size: 2, value: points.positions },
      getRadius: { size: 1, value: radii },
    },
    length: counts.length,
  }
}

export function radiusScale(zoom: number) {
  if (zoom < 10) return 6 + (Math.max(0, zoom - 4) * 5) / 6
  if (zoom < 12) return 11 + (zoom - 10) * 4.5
  return 20 + Math.min(4, zoom - 12) * 9
}

/** The bright centre occupies about a quarter of the full glow. */
export function coreRadius(count: number, zoom: number, top: number) {
  return (size(count, top) * radiusScale(zoom)) / 4
}

/** Distance to the core in CSS pixels on the flat map, with room for a fingertip. */
export function nearest(
  points: Locations,
  counts: Uint32Array,
  at: { x: number; y: number },
  zoom: number,
  top: number,
) {
  const world = 512 * 2 ** zoom
  let best = 20
  let picked: number | undefined
  for (let i = 0; i < counts.length; i++) {
    const count = counts[i]!
    if (!count) continue
    const dx = (points.x[i]! - at.x) * world
    const dy = (points.y[i]! - at.y) * world
    if (Math.abs(dx) > 40 || Math.abs(dy) > 40) continue
    const gap = Math.hypot(dx, dy) - coreRadius(count, zoom, top)
    if (gap < best) {
      best = gap
      picked = i
    }
  }
  return picked
}
