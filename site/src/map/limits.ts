import { type LngLat, MercatorCoordinate, type PaddingOptions } from 'maplibre-gl'

import { ZOOM } from '../links'
import { BC } from './bounds'

const nw = MercatorCoordinate.fromLngLat([BC[0], BC[3]])
const se = MercatorCoordinate.fromLngLat([BC[2], BC[1]])
const spanX = se.x - nw.x
const spanY = se.y - nw.y

/** Bring north back up over the last zoom level so the whole province fits. */
export function limitedBearing(bearing: number, zoom: number, minZoom: number) {
  const turn = 180 * Math.max(0, zoom - minZoom)
  return Math.max(-turn, Math.min(turn, bearing))
}

/** How far down the map above a half-open sheet to reveal a tapped Location. */
export const ABOVE_SHEET = 0.7

/** From a point on a flat map to the camera centre, in screen pixels turned with the map. */
export function shifted(
  point: MercatorCoordinate,
  dx: number,
  dy: number,
  zoom: number,
  bearing: number,
) {
  const radians = (bearing * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const world = 512 * 2 ** zoom
  return new MercatorCoordinate(
    point.x + (dx * cos - dy * sin) / world,
    point.y + (dx * sin + dy * cos) / world,
  )
}

const middle = new MercatorCoordinate((nw.x + se.x) / 2, (nw.y + se.y) / 2)

/** Fit BC in what the menu leaves. MapLibre measures a Mercator world in 512-pixel tiles. */
export function limits(
  width: number,
  height: number,
  padding: Required<PaddingOptions>,
  bearing = () => 0,
) {
  const { bottom, left, right, top } = padding
  const fit = Math.min((width - left - right) / spanX, (height - top - bottom) / spanY)
  const minZoom = Math.log2(Math.max(512, fit) / 512)

  function constrain(center: LngLat, requested: number) {
    const zoom = Math.min(ZOOM.max, Math.max(minZoom, requested))
    // The uncovered middle starts pinned to BC and can reach any edge one zoom level in.
    const travel = Math.min(1, zoom - minZoom)
    const turn = limitedBearing(bearing(), zoom, minZoom)
    const origin = shifted(middle, (right - left) / 2, (bottom - top) / 2, zoom, turn)
    // A tap can bring up a half-open sheet. Leave room for reveal() to lift the
    // southernmost Location to 70% of the height above it, even on a turned map.
    const lift = bottom > top ? Math.max(0, (height * (1 - ABOVE_SHEET) - (bottom - top)) / 2) : 0
    const raised = shifted(origin, 0, lift * travel, zoom, turn)
    const point = MercatorCoordinate.fromLngLat(center)
    function clamp(value: number, start: number, end: number, span: number) {
      const reach = (span * travel) / 2
      return Math.max(Math.min(start, end) - reach, Math.min(Math.max(start, end) + reach, value))
    }
    const x = clamp(point.x, origin.x, raised.x, spanX)
    const y = clamp(point.y, origin.y, raised.y, spanY)
    if (x === point.x && y === point.y) return { center, zoom }
    return { center: new MercatorCoordinate(x, y).toLngLat(), zoom }
  }
  /** A vertical pan normally suffices. Near the limit, find the first zoom where the
   * Location can sit above the sheet, centred horizontally. One level in reaches all of BC. */
  function revealCamera(point: MercatorCoordinate, x: number, zoom: number) {
    const dy = (height * (1 - ABOVE_SHEET)) / 2
    const target = (z: number, dx = 0) => shifted(point, dx, dy, z, bearing()).toLngLat()
    const allowed = (center: LngLat, z: number) => constrain(center, z).center === center
    if (zoom >= minZoom + 1 || allowed(target(zoom, width / 2 - x), zoom)) return

    let low = zoom
    let high = minZoom + 1
    while (high - low > 0.001) {
      const mid = (low + high) / 2
      if (allowed(target(mid), mid)) high = mid
      else low = mid
    }
    return { center: target(high), zoom: high }
  }
  return { constrain, minZoom, revealCamera }
}
