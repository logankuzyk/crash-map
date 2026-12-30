import { expect, test } from 'vitest'

import { colour, columnColour, keyRamp, lightOpacity } from './frost'

const sum = ([r, g, b]: number[]) => r! + g! + b!

test('more Crashes are lighter in dark mode and darker in light mode', () => {
  const [one, some, most] = [1, 50, 500].map((count) => sum(columnColour(count, 500, 'dark')))
  expect(one).toBeLessThan(some!)
  expect(some).toBeLessThan(most!)
  const [pale, mid, dark] = [1, 50, 500].map((count) => sum(columnColour(count, 500, 'light')))
  expect(pale).toBeGreaterThan(mid!)
  expect(mid).toBeGreaterThan(dark!)
})

test('dark columns keep the colours of the lights', () => {
  for (const count of [1, 7, 120, 900])
    expect(columnColour(count, 500, 'dark')).toEqual(colour(count, 500).slice(0, 3))
})

test('the colour key starts and ends with the colours of the columns', () => {
  const css = (count: number, top: number) => `rgb(${columnColour(count, top, 'light').join(' ')})`
  for (const top of [10, 500]) {
    const ramp = keyRamp('light', top)
    expect(ramp[0]).toBe(css(1, top))
    expect(ramp.at(-1)).toBe(css(top, top))
  }
})

test('light mode’s ink grows stronger closer in, so cities don’t fill in from far away', () => {
  const zooms = [3, 5, 7, 9, 11, 16].map((zoom) => lightOpacity(zoom, 'light'))
  expect(zooms).toEqual(zooms.toSorted((a, b) => a - b))
  expect(zooms[0]).toBeLessThan(0.01)
  expect(zooms.at(-1)).toBeGreaterThan(0.75)
})
