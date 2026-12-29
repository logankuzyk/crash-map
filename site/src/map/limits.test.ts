import { LngLat, MercatorCoordinate } from 'maplibre-gl'
import { expect, test } from 'vitest'

import { limits } from './limits'

test.each([
  [1440, 900, 496, 0, 0],
  [1920, 1080, 656, 0, 0],
  [390, 844, 0, 104, 54],
  [844, 390, 0, 104, 54],
] as const)('BC fills the uncovered map at %i by %i', (width, height, left, bottom, top) => {
  const { constrain, minZoom } = limits(width, height, { bottom, left, right: 0, top })
  const { center, zoom } = constrain(new LngLat(-125, 54), 0)
  expect(zoom).toBe(minZoom)
  expect(constrain(new LngLat(-90, 30), zoom).center).toEqual(center)
  const middle = MercatorCoordinate.fromLngLat(center)
  const nw = MercatorCoordinate.fromLngLat([-139.14, 60.04])
  const se = MercatorCoordinate.fromLngLat([-113.99, 48.18])
  const world = 512 * 2 ** zoom
  const x = width / 2 + (nw.x - middle.x) * world
  const y = height / 2 + (nw.y - middle.y) * world
  expect(x - left).toBeCloseTo(width / 2 - (se.x - middle.x) * world)
  expect(y - top).toBeCloseTo(height / 2 - bottom - (se.y - middle.y) * world)
  expect(Math.min(x - left, y - top)).toBeCloseTo(0)
})

test('street zoom reaches the edges but stops a drag past BC', () => {
  const { constrain } = limits(1440, 900, { bottom: 0, left: 496, right: 0, top: 0 })
  for (const point of [new LngLat(-139.06, 60), new LngLat(-114.03, 48.2)]) {
    expect(constrain(point, 15.5).center).toEqual(point)
  }
  expect(constrain(new LngLat(-90, 30), 15.5).center.lng).toBeLessThan(-113)
})

test.each([
  [6, 90, 0, -248],
  [7, 0, -248, 0],
  [8, 180, 248, 0],
])('Fernie can sit in the middle at zoom %i and bearing %i', (zoom, bearing, dx, dy) => {
  const { constrain } = limits(
    1440,
    900,
    { bottom: 10, left: 506, right: 10, top: 10 },
    () => bearing,
  )
  const point = MercatorCoordinate.fromLngLat([-115.063, 49.504])
  const world = 512 * 2 ** zoom
  const center = new MercatorCoordinate(point.x + dx / world, point.y + dy / world).toLngLat()
  expect(constrain(center, zoom).center).toEqual(center)
})

test.each([5, 6, 7])('Victoria can rise clear of a half-open sheet at zoom %i', (zoom) => {
  const { constrain } = limits(390, 844, { bottom: 123, left: 10, right: 10, top: 64 })
  const victoria = MercatorCoordinate.fromLngLat([-123.3656, 48.4284])
  const center = new MercatorCoordinate(
    victoria.x,
    victoria.y + (844 * 0.15) / (512 * 2 ** zoom),
  ).toLngLat()
  expect(constrain(center, zoom).center).toEqual(center)
})

test('a reveal uses the first zoom that leaves room above the sheet', () => {
  const { constrain, minZoom, revealCamera } = limits(390, 844, {
    bottom: 124,
    left: 10,
    right: 10,
    top: 64,
  })
  const point = MercatorCoordinate.fromLngLat([-123.1, 49.25])
  const { center, zoom } = revealCamera(point, 246, minZoom)!
  expect(zoom).toBeGreaterThan(minZoom)
  expect(zoom).toBeLessThan(minZoom + 1)
  const y = (z: number) => {
    const target = new MercatorCoordinate(point.x, point.y + 126.6 / (512 * 2 ** z))
    const camera = MercatorCoordinate.fromLngLat(constrain(target.toLngLat(), z).center)
    return 422 + (point.y - camera.y) * 512 * 2 ** z
  }
  expect(center.lng).toBeCloseTo(-123.1)
  expect(y(zoom)).toBeCloseTo(295.4)
  expect(y(zoom - 0.001)).toBeGreaterThan(295.4)
  expect(revealCamera(point, 195, zoom + 0.01)).toBeUndefined()
  expect(revealCamera(point, 195, 5)).toBeUndefined()
})
