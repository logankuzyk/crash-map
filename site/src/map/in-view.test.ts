import { type Map, MercatorCoordinate } from 'maplibre-gl'
import { expect, test } from 'vitest'

import { groundInView, locateInView } from './in-view'

const ground = (x: number, y: number) => new MercatorCoordinate(x, y).toLngLat()

function camera(unproject: (point: [number, number]) => ReturnType<typeof ground>, pitch = 0) {
  return {
    getContainer: () => ({ clientHeight: 100, clientWidth: 100 }),
    getPadding: () => ({ bottom: 0, left: 0, right: 0, top: 0 }),
    getPitch: () => pitch,
    getVerticalFieldOfView: () => 60,
    unproject,
  } as unknown as Map
}

test('counts Crashes inside the uncovered quadrilateral and keeps Location indices for other years', () => {
  const map = camera(([x, y]) => {
    // The back is wider than the front. The two axes are rotated on the ground.
    const across = ((x - 50) * (2 - y / 100)) / 1000
    return ground(0.2 + across + y / 2000, 0.35 - across + y / 2000)
  })
  const cover = { bottom: 20, left: 15, right: 10, top: 5 }
  const points = [
    [20, 10],
    [89, 79],
    [0, 10],
    [80, 90],
    [95, 10],
    [20, 0],
  ].map(([x, y]) => MercatorCoordinate.fromLngLat(map.unproject([x!, y!])))
  const coordinates = {
    x: Float64Array.from(points, (p) => p.x),
    y: Float64Array.from(points, (p) => p.y),
  }
  expect(
    locateInView(coordinates, Uint32Array.of(12, 0, 50, 50, 50, 50), groundInView(map, cover)),
  ).toEqual({ locations: Uint32Array.of(0, 1), total: 12 })
})

test('when the top is sky, tests the side edges and bottom without a back edge across the ground', () => {
  const map = camera(([x, y]) => {
    const depth = 1 / (y - (50 - 50 / Math.tan(Math.PI / 6) / Math.tan((65 * Math.PI) / 180)))
    return ground(0.3 + ((x - 50) * depth) / 500, 0.35 - depth)
  }, 65)
  const points = [
    [40, 18],
    [40, 90],
    [10, 60],
    [90, 60],
    [40, 99],
  ].map(([x, y]) => MercatorCoordinate.fromLngLat(map.unproject([x!, y!])))
  const coordinates = {
    x: Float64Array.from(points, (p) => p.x),
    y: Float64Array.from(points, (p) => p.y),
  }
  expect(
    locateInView(
      coordinates,
      Uint32Array.of(1, 2, 4, 8, 16),
      groundInView(map, { bottom: 5, left: 20, right: 20 }),
    ),
  ).toEqual({ locations: Uint32Array.of(0, 1), total: 3 })
  expect(groundInView(map, { bottom: 94 })).toBeUndefined()
})
