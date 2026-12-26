// Whether somewhere is in BC, to within about a kilometre of the border.
import boundaryText from '../../../crash_import/bc-boundary.geojson?raw'

/** The checked-in boundary reaches this far past BC, so take it back off. See
 * docs/background-map.md. */
const BUFFER = 4000

/** Longitudes and latitudes of the United States south of BC: the 49th parallel, then the line
 * through the Gulf and San Juan Islands and Juan de Fuca Strait. The boundary file is too coarse
 * here, where Point Roberts is only 4 km wide. */
const SOUTH: Ring = [
  [-124.75, 48.49],
  [-124, 48.27],
  [-123.55, 48.23],
  [-123.25, 48.3],
  [-123.115, 48.42],
  [-123.2, 48.55],
  [-123.27, 48.69],
  [-123.01, 48.767],
  [-123.01, 48.832],
  [-123.322, 49.002],
  [-113, 49.0005],
  [-113, 40],
  [-124.75, 40],
]

type Ring = [number, number][]

const { coordinates } = JSON.parse(boundaryText) as { coordinates: Ring[][] }
const rings = coordinates.flat()

export function inBritishColumbia({
  latitude,
  longitude,
}: {
  latitude: number
  longitude: number
}) {
  if (contains(SOUTH, longitude, latitude)) return false
  if (!rings.some((ring) => contains(ring, longitude, latitude))) return false
  // Near the 49th parallel the line above is the better border.
  if (latitude < 49.1 && longitude < -114.1) return true
  return rings.every((ring) => metresFrom(ring, longitude, latitude) >= BUFFER)
}

function contains(ring: Ring, x: number, y: number) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i]!
    const [bx, by] = ring[j]!
    if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside
  }
  return inside
}

/** Over a few kilometres the Earth is flat enough. */
function metresFrom(ring: Ring, longitude: number, latitude: number) {
  const north = 111_195
  const east = north * Math.cos((latitude * Math.PI) / 180)
  let nearest = Infinity
  for (let i = 1; i < ring.length; i++) {
    const ax = (ring[i - 1]![0] - longitude) * east
    const ay = (ring[i - 1]![1] - latitude) * north
    const dx = (ring[i]![0] - longitude) * east - ax
    const dy = (ring[i]![1] - latitude) * north - ay
    const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
    nearest = Math.min(nearest, Math.hypot(ax + t * dx, ay + t * dy))
  }
  return nearest
}
