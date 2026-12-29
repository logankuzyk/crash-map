import { type LngLat, MercatorCoordinate, type PaddingOptions } from 'maplibre-gl'

import { ZOOM } from '../links'
import { BC } from './bounds'

const nw = MercatorCoordinate.fromLngLat([BC[0], BC[3]])
const se = MercatorCoordinate.fromLngLat([BC[2], BC[1]])
const spanX = se.x - nw.x
const spanY = se.y - nw.y

/** Fit BC in what the menu leaves. MapLibre measures a Mercator world in 512-pixel tiles. */
export function limits(width: number, height: number, padding: Required<PaddingOptions>) {
  const { bottom, left, right, top } = padding
  const fit = Math.min((width - left - right) / spanX, (height - top - bottom) / spanY)
  const minZoom = Math.log2(Math.max(512, fit) / 512)

  function constrain(center: LngLat, requested: number) {
    const zoom = Math.min(ZOOM.max, Math.max(minZoom, requested))
    const world = 512 * 2 ** zoom
    // At the limit there's only one possible centre. As BC grows, allow a drag by the
    // extra ground on each side, keeping the same margin around the boundary.
    const travel = (1 - 2 ** (minZoom - zoom)) / 2
    const point = MercatorCoordinate.fromLngLat(center)
    function clamp(value: number, middle: number, span: number) {
      const reach = span * travel
      return Math.max(middle - reach, Math.min(middle + reach, value))
    }
    const x = clamp(point.x, (nw.x + se.x + (right - left) / world) / 2, spanX)
    const y = clamp(point.y, (nw.y + se.y + (bottom - top) / world) / 2, spanY)
    if (x === point.x && y === point.y) return { center, zoom }
    return { center: new MercatorCoordinate(x, y).toLngLat(), zoom }
  }
  return { constrain, minZoom }
}
