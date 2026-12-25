import words from '@words'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import { MapPage } from './map-page'

test('credits OpenStreetMap, linked to its copyright page', () => {
  const html = renderToStaticMarkup(<MapPage words={words.map} />)

  expect(html).toContain('<a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>')
})
