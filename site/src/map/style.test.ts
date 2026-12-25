import type { LayerSpecification } from 'maplibre-gl'
import { expect, test } from 'vitest'

import { backgroundStyle, LABELS_START } from './style'

const style = backgroundStyle('pmtiles://https://tiles.example/bc.pmtiles')
const layer = (id: string) => style.layers.find((found) => found.id === id) as LayerSpecification

test('has near-black land and a navy sea', () => {
  expect(layer('sea')).toMatchObject({ paint: { 'background-color': '#12243a' } })
  expect(layer('land')).toMatchObject({ paint: { 'fill-color': '#07090d' } })
  expect(layer('water')).toMatchObject({ paint: { 'fill-color': '#12243a' } })
})

test('draws labels in the page’s own font', () => {
  expect(style.glyphs).toBeUndefined()
})

test('names cities zoomed out and streets only up close', () => {
  expect(layer('place-names')).toMatchObject({ filter: ['==', 'kind', 'locality'] })
  expect(layer('street-names').minzoom).toBeGreaterThanOrEqual(14)
})

test('never names streams', () => {
  expect(JSON.stringify(layer('water-names'))).toContain('"!in","kind","stream"')
})

test('enlarges the tile above where the file leaves tiles out', () => {
  expect(style.sources.background).toMatchObject({
    sparse: true,
    url: 'pmtiles://https://tiles.example/bc.pmtiles',
  })
})

test('inserts the lights below the first label', () => {
  expect(style.layers.find((layer) => layer.type === 'symbol')?.id).toBe(LABELS_START)
})
