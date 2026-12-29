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
