import { expect, test } from 'vitest'

import { Tilt } from './tilt'

test('zoom raises and lowers the columns and camera together', () => {
  const tilt = new Tilt()
  expect(tilt.pitch(12)).toBe(0)
  expect(tilt.pitch(13.7)).toBeCloseTo(25)
  expect(tilt.pitch(14.6)).toBe(50)
  expect(tilt.pitch(13.7)).toBeCloseTo(25)
})

test('a hand tilt lasts until zooming out past the lights', () => {
  const tilt = new Tilt()
  tilt.remember(15, 32)
  expect(tilt.pitch(17)).toBe(32)
  expect(tilt.pitch(13.7)).toBeCloseTo(16)
  expect(tilt.pitch(12.8)).toBe(0)
  expect(tilt.pitch(15)).toBe(50)
})

test('tilting partway through the rise keeps that angle when zooming closer', () => {
  const tilt = new Tilt()
  tilt.remember(13.7, 40)
  expect(tilt.pitch(13.7)).toBe(40)
  expect(tilt.pitch(15)).toBe(40)
  tilt.depth = 0
  expect(tilt.pitch(15)).toBe(0)
})
