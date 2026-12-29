import type { WebMercatorViewport } from '@deck.gl/core'

// The three pairs of parallel sides of a hexagon with its first vertex at 30 degrees.
const axes = [
  [1, 0],
  [0.5, Math.sqrt(3) / 2],
  [-0.5, Math.sqrt(3) / 2],
] as const

const corners = Array.from({ length: 6 }, (_, i) => {
  const angle = ((i + 0.5) * Math.PI) / 3
  return [Math.cos(angle), Math.sin(angle)] as const
})

type Pixel = [number, number, number]

/** Follow the pointer from the ground towards the camera in deck.gl common units.
 * The highest intersection along this ray is the one the visitor sees. */
export function columnHit(
  view: WebMercatorViewport,
  columns: readonly { at: [number, number]; id: number }[],
  radius: number,
  elevation: (id: number) => number,
  x: number,
  y: number,
  tolerance = 0,
  label?: number,
) {
  const [gx, gy] = view.projectFlat(view.unproject([x, y]))
  const camera = view.cameraPosition
  const dx = (camera[0]! - gx) / camera[2]!
  const dy = (camera[1]! - gy) / camera[2]!
  const half = (radius * Math.sqrt(3)) / 2
  let highest = -Infinity
  let hit: number | undefined
  let nearby: number | undefined
  let best = Infinity
  let depth = Infinity
  // The centres are already in common units. Project directly to avoid a
  // second longitude/latitude conversion for every corner.
  const m = view.pixelProjectionMatrix
  const minCornerW = Math.min(...corners.map(([a, b]) => radius * (m[3]! * a + m[7]! * b)))
  function pixel(a: number, b: number, z: number): Pixel {
    const w = m[3]! * a + m[7]! * b + m[11]! * z + m[15]!
    return [
      (m[0]! * a + m[4]! * b + m[8]! * z + m[12]!) / w,
      (m[1]! * a + m[5]! * b + m[9]! * z + m[13]!) / w,
      (m[2]! * a + m[6]! * b + m[10]! * z + m[14]!) / w,
    ]
  }

  function edge(id: number, [ax, ay, az]: Pixel, [bx, by, bz]: Pixel) {
    const u = bx - ax
    const v = by - ay
    const length2 = u * u + v * v
    const t = length2 ? Math.max(0, Math.min(1, ((x - ax) * u + (y - ay) * v) / length2)) : 1
    const gap = Math.hypot(x - ax - t * u, y - ay - t * v)
    if (gap > tolerance) return
    // Resolve distances to the same CSS pixel in favour of the nearer face.
    const distance = Math.round(gap)
    const z = az + t * (bz - az)
    if (distance < best || (distance === best && z < depth)) {
      nearby = id
      best = distance
      depth = z
    }
  }

  for (const { at, id } of columns) {
    const [cx, cy, height] = view.projectPosition([...at, elevation(id)])
    let low = 0
    let high = height
    // Clip the range of possible heights against each pair of sides.
    for (const [a, b] of axes) {
      const offset = (gx - cx) * a + (gy - cy) * b
      const slope = dx * a + dy * b
      if (slope === 0) {
        if (Math.abs(offset) > half) high = -Infinity
      } else {
        const start = (-half - offset) / slope
        const end = (half - offset) / slope
        low = Math.max(low, Math.min(start, end))
        high = Math.min(high, Math.max(start, end))
      }
      if (low > high) break
    }
    if (high >= low && high >= highest) {
      highest = high
      hit = id
    }
    if (hit !== undefined || label !== undefined || !tolerance) continue

    // An edge crossing the camera plane projects through infinity. Joining
    // its endpoints on screen would make it catch clicks across the map.
    const baseW = m[3]! * cx + m[7]! * cy + m[15]!
    if (baseW + Math.min(0, m[11]! * height) + minCornerW <= 0) continue

    // Only project the edges of columns close to the pointer. Leave room
    // for perspective to widen the footprint and tip the shaft sideways.
    const [bx, by] = pixel(cx, cy, 0)
    const [tx, ty] = pixel(cx, cy, height)
    const margin = tolerance + 3 * radius * view.scale
    if (
      x < Math.min(bx, tx) - margin ||
      x > Math.max(bx, tx) + margin ||
      y < Math.min(by, ty) - margin ||
      y > Math.max(by, ty) + margin
    )
      continue
    const base = corners.map(([a, b]) => pixel(cx + radius * a, cy + radius * b, 0))
    const top = corners.map(([a, b]) => pixel(cx + radius * a, cy + radius * b, height))
    for (let i = 0; i < corners.length; i++) {
      const next = (i + 1) % corners.length
      edge(id, base[i]!, base[next]!)
      edge(id, top[i]!, top[next]!)
      edge(id, base[i]!, top[i]!)
    }
  }
  return hit ?? label ?? nearby
}
