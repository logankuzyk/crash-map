import { expect, test } from 'vitest'

import { inBritishColumbia } from './bc'

test.each([
  ['Vancouver', 49.2827, -123.1207],
  ['Victoria', 48.4284, -123.3656],
  ['Saturna Island', 48.784, -123.135],
  ['Tsawwassen', 49.01, -123.08],
  ['White Rock', 49.025, -122.803],
  ['Osoyoos', 49.0325, -119.466],
  ['Fernie', 49.504, -115.063],
  ['Field', 51.397, -116.49],
  ['Prince George', 53.9171, -122.7497],
  ['Dawson Creek', 55.7596, -120.2377],
  ['Atlin', 59.578, -133.69],
  ['Stewart', 55.94, -129.99],
])('%s is in BC', (_, latitude, longitude) => {
  expect(inBritishColumbia({ latitude, longitude })).toBe(true)
})

test.each([
  ['Point Roberts', 48.985, -123.077],
  ['Blaine', 48.993, -122.747],
  ['Sumas', 48.995, -122.265],
  ['Oroville', 48.94, -119.435],
  ['Friday Harbor', 48.535, -123.016],
  ['Port Angeles', 48.118, -123.43],
  ['Seattle', 47.6062, -122.3321],
  ['Banff', 51.1784, -115.5708],
  ['Lake Louise', 51.425, -116.18],
  ['Jasper', 52.873, -118.081],
  ['Grande Prairie', 55.17, -118.8],
  ['Watson Lake', 60.063, -128.71],
  ['Juneau', 58.3, -134.42],
  ['Ketchikan', 55.34, -131.64],
  ['London', 51.5, -0.12],
])('%s is outside BC', (_, latitude, longitude) => {
  expect(inBritishColumbia({ latitude, longitude })).toBe(false)
})
