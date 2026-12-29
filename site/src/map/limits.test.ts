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
