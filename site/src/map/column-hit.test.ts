import { WebMercatorViewport } from '@deck.gl/core'
import { expect, test } from 'vitest'

import { columnHit } from './column-hit'

const camera = { height: 800, latitude: 49, longitude: -123, width: 1200, zoom: 16 }
const radius = 8 / 2 ** camera.zoom
const at: [number, number] = [-123, 49]
const column = { at, id: 0 }

test.each([0, 15, 50, 65])('hits the cap and sides at %i degrees of tilt', (pitch) => {
  const view = new WebMercatorViewport({ ...camera, bearing: -115, pitch })
  for (const z of [0, 30, 60]) {
    const [x, y] = view.project([...at, z])
    expect(columnHit(view, [column], radius, () => 60, x!, y!)).toBe(0)
  }
})

test('respects the hexagonal footprint and the current rise', () => {
  const view = new WebMercatorViewport(camera)
  expect(columnHit(view, [column], radius, () => 1, 606, 400)).toBe(0)
  expect(columnHit(view, [column], radius, () => 1, 607.5, 400)).toBeUndefined()
  expect(columnHit(view, [column], radius, () => 1, 600, 407.5)).toBe(0)
  const tilted = new WebMercatorViewport({ ...camera, pitch: 55 })
  expect(columnHit(tilted, [column], radius, () => 10, 600, 360)).toBeUndefined()
  expect(columnHit(tilted, [column], radius, () => 60, 600, 360)).toBe(0)
})

test('the nearer face hides the farther column regardless of draw order', () => {
  const view = new WebMercatorViewport({ ...camera, pitch: 60 })
  const front = { at: [-123, 48.9996] as [number, number], id: 1 }
  const hit = (data: (typeof column)[]) => columnHit(view, data, radius, () => 60, 600, 380)
  expect(hit([column])).toBe(0)
  expect(hit([front, column])).toBe(1)
  expect(hit([column, front])).toBe(1)
})

test('allows a near miss beside the shaft, after checking raised counts', () => {
  const view = new WebMercatorViewport({ ...camera, pitch: 55 })
  const hit = (x: number, tolerance: number, label?: number) =>
    columnHit(view, [column], radius, () => 60, x, 360, tolerance, label)
  expect(hit(613, 0)).toBeUndefined()
  expect(hit(613, 8)).toBe(0)
  expect(hit(615.5, 8)).toBeUndefined()
  expect(hit(615.5, 16)).toBe(0)
  expect(hit(613, 8, 1)).toBe(1)
  expect(hit(600, 8, 1)).toBe(0)
})

test('an exact hit near a hexagon vertex beats a closer axis outside a face', () => {
  const view = new WebMercatorViewport(camera)
  const other = { at: view.unproject([607.2, 407.5]) as [number, number], id: 1 }
  expect(columnHit(view, [other], radius, () => 1, 600, 407.5)).toBeUndefined()
  expect(columnHit(view, [other, column], radius, () => 1, 600, 407.5, 8)).toBe(0)
})

test('near misses favour the nearest edge, then depth at the same pixel distance', () => {
  const view = new WebMercatorViewport(camera)
  const other = { at: view.unproject([626, 400]) as [number, number], id: 1 }
  const pick = (x: number) =>
    columnHit(view, [column, other], radius, (id) => (id ? 10 : 1), x, 400, 8)
  expect(pick(612)).toBe(0)
  expect(pick(613)).toBe(1)
})

test('a column crossing the camera plane cannot catch a near miss on screen', () => {
  const view = new WebMercatorViewport({ ...camera, pitch: 50 })
  // The base is in front of the camera, but the cap projects behind it.
  const behind = { at: [-123, 48.9893] as [number, number], id: 1 }
  expect(columnHit(view, [behind], radius, () => 90, 600, 400, 8)).toBeUndefined()
})
