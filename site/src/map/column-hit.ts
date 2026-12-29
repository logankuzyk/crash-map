import type { WebMercatorViewport } from '@deck.gl/core'

// The three pairs of parallel sides of a hexagon with its first vertex at 30 degrees.
const axes = [
  [1, 0],
  [0.5, Math.sqrt(3) / 2],
  [-0.5, Math.sqrt(3) / 2],
] as const

/** Follow the pointer from the ground towards the camera in deck.gl common units.
 * The highest intersection along this ray is the one the visitor sees. */
export function columnHit(
  view: WebMercatorViewport,
  columns: readonly { at: [number, number]; id: number }[],
  radius: number,
  elevation: (id: number) => number,
  x: number,
  y: number,
) {
  const [gx, gy] = view.projectFlat(view.unproject([x, y]))
  const camera = view.cameraPosition
  const dx = (camera[0]! - gx) / camera[2]!
  const dy = (camera[1]! - gy) / camera[2]!
  const half = (radius * Math.sqrt(3)) / 2
  let highest = -Infinity
  let hit: number | undefined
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
  }
  return hit
}
