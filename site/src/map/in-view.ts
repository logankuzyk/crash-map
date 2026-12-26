import { type Map, MercatorCoordinate, type PaddingOptions } from 'maplibre-gl'

/** `folded` is for a desktop's panel. */
export type CoveredEdges = Readonly<Partial<PaddingOptions> & { folded?: boolean }>

export interface InView {
  /** Indices in the Edition, including Locations with no Crashes under the current filters. */
  locations: Uint32Array
  total: number
}

type Edge = [x: number, y: number, offset: number]

function edge(a: MercatorCoordinate, b: MercatorCoordinate): Edge {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  return [-dy / length, dx / length, (dy * a.x - dx * a.y) / length]
}

/** The four edges of the uncovered screen, projected onto the ground in Mercator coordinates. */
export function groundInView(map: Map, cover: CoveredEdges): [Edge, Edge, Edge, Edge] | undefined {
  const { clientHeight: height, clientWidth: width } = map.getContainer()
  const { bottom = 0, left = 0, right = 0, top = 0 } = cover
  const endX = width - right
  const endY = height - bottom
  if (endX <= left || endY <= top) return

  // Above the horizon a ray meets the ground behind the camera. In that case the
  // side edges still extend forward, but there is no far edge across the ground.
  const pitch = (map.getPitch() * Math.PI) / 180
  const camera = map.getPadding()
  const centerY = Math.min(
    height,
    Math.max(0, (height + (camera.top ?? 0) - (camera.bottom ?? 0)) / 2),
  )
  const distance = height / (2 * Math.tan((map.getVerticalFieldOfView() * Math.PI) / 360))
  const horizon = centerY - distance / Math.tan(pitch)
  if (endY <= horizon) return
  const open = top <= horizon
  const y = open ? (endY + horizon) / 2 : top
  const at = (x: number, y: number) => MercatorCoordinate.fromLngLat(map.unproject([x, y]))
  const tl = at(left, y)
  const tr = at(endX, y)
  const br = at(endX, endY)
  const bl = at(left, endY)
  return [open ? [0, 0, 0] : edge(tl, tr), edge(tr, br), edge(br, bl), edge(bl, tl)]
}

export function locateInView(
  { x, y }: { x: Float64Array; y: Float64Array },
  counts: Uint32Array,
  edges: ReturnType<typeof groundInView>,
  found: Uint32Array = new Uint32Array(counts.length),
): InView {
  if (!edges) return { locations: new Uint32Array(), total: 0 }
  const [[ax, ay, a], [bx, by, b], [cx, cy, c], [dx, dy, d]] = edges
  let total = 0
  let length = 0
  // Allow for rounding at the four edges after unprojecting and converting back to Mercator.
  const tolerance = -1e-12
  for (let i = 0; i < counts.length; i++) {
    const mx = x[i]!
    const my = y[i]!
    if (
      ax * mx + ay * my + a < tolerance ||
      bx * mx + by * my + b < tolerance ||
      cx * mx + cy * my + c < tolerance ||
      dx * mx + dy * my + d < tolerance
    )
      continue
    found[length++] = i
    total += counts[i]!
  }
  return { locations: found.slice(0, length), total }
}
