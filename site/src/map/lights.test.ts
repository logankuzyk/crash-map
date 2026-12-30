import { expect, test } from 'vitest'

import { colour, countAt, fadeTop, scaleTop } from './frost'
import { lightData, locations, nearest, spreadReach } from './lights'

test('white follows the busiest Locations, ignoring zeros and rare extremes', () => {
  expect(scaleTop(new Uint32Array())).toBe(20)
  const values = new Uint32Array(4000)
  values.fill(13, 1999)
  values[3999] = 700
  expect(scaleTop(values)).toBe(20)
  expect(colour(500, 500)).toEqual([244, 251, 253, 255])
  expect(colour(20, 20)).toEqual(colour(700, 20))
  expect(countAt(0.5, 500)).toBe(96)
})

const points = locations({
  latitudes: new Int32Array([49000000, 49000000]),
  longitudes: new Int32Array([-123000000, -123001000]),
})

test('a recount changes the lights even when it reuses the counts and total', () => {
  const counts = new Uint32Array([0, 5])
  const first = lightData(points, counts, 5)
  counts.reverse()
  const second = lightData(points, counts, 5)
  expect(first.attributes.getRadius.value[0]).toBe(0)
  expect(second.attributes.getRadius.value[0]).toBeGreaterThan(1)
  expect(second.attributes.getFillColor.value[7]).toBe(0)
})

test('picks nearby visible lights only, allowing a finger-width target', () => {
  const counts = new Uint32Array([0, 1])
  const at = { x: points.x[1]! + 15 / (512 * 2 ** 16), y: points.y[1]! }
  expect(nearest(points, counts, at, 16, 500)).toBe(1)
  expect(nearest(points, counts, at, 18, 500)).toBeUndefined()
  counts.fill(0)
  expect(nearest(points, counts, at, 16, 500)).toBeUndefined()
})

test('the fading scale uses whole Crash counts and keeps the white floor', () => {
  expect(fadeTop(300, 20, 0)).toBe(300)
  expect(fadeTop(300, 20, 0.5)).toBe(77)
  expect(fadeTop(300, 20, 1)).toBe(20)
  expect(colour(4999, 5000)).not.toEqual(colour(5000, 5000))
})

test('distance starts at the link and follows its latitude', () => {
  const north = locations(
    {
      latitudes: new Int32Array([60000000, 60000000, 59000000]),
      longitudes: new Int32Array([-130000000, -129000000, -130000000]),
    },
    { latitude: 60, longitude: -130 },
  )
  expect([...north.distance]).toEqual([0, 55.5, 111])
})

test('without a link, distance starts downtown in Vancouver', () => {
  const crashes = {
    latitudes: new Int32Array([49282700, 50282700]),
    longitudes: new Int32Array([-123118700, -123118700]),
  }
  const { distance } = locations(crashes)
  expect(distance[0]).toBeCloseTo(0)
  expect(distance[1]).toBeCloseTo(111)
})

test('a linked spread runs from the first lit Location in view to the last', () => {
  const distance = new Float32Array([0.5, 2, 6, 100])
  const all = new Uint32Array([0, 1, 2])
  const near = spreadReach(distance, new Uint32Array([1, 1, 0, 1]), all)
  expect(near.start).toBe(0.5)
  // Its soft edge has passed the last one by the end.
  expect(near.end * 0.72).toBeCloseTo(2)
  // Nothing in view is lit.
  const none = spreadReach(distance, new Uint32Array(4), all)
  expect(none.end).toBeGreaterThan(none.start)
  expect(none.start).toBeLessThan(0.01)
})
