import words from '@words'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import { DEFAULT_FILTERS } from './filters'
import { MapPage } from './map-page'
import { countLine, Menu } from './menu'

test('shows the site heading once and links both footer destinations', () => {
  const html = renderToStaticMarkup(<MapPage words={words.map} />)

  expect(html.match(/<h1>/g)).toHaveLength(1)
  expect(html).toContain(words.site.tagline)
  expect(html.match(/role="combobox"/g)).toHaveLength(1)
  expect(html).toContain(`aria-label="${words.search.prompt}"`)
  expect(html).toContain('href="/about.html"')
  expect(html).toContain('<a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>')
})

test('the count uses the Edition years or explains the filters', () => {
  expect(countLine(12345, false)).toBe('12,345 crashes in view, 2024–2025')
  expect(countLine(1, true)).toBe('1 crash in view matches your filters')
  expect(countLine(0, true)).toBe('0 crashes in view match your filters')
})

test('the filtered panel shows the BC total and only the relevant notes', () => {
  const html = renderToStaticMarkup(
    <Menu
      across={10718}
      filters={{ ...DEFAULT_FILTERS, includeParking: true }}
      folded={false}
      foldedHeight={104}
      height={0}
      moving={false}
      onFilterChange={() => {}}
      outside
      phone={false}
      reset={() => {}}
      resize={() => {}}
      toggle={() => {}}
      total={3298}
    />,
  )
  expect(html).toContain('10,718 across BC')
  expect(html).toContain(words.filters.reset)
  expect(html).toContain(words.map.outside)
  expect(html).not.toContain(words.map.parking)
  expect(html).toContain('aria-live="polite"')
})
