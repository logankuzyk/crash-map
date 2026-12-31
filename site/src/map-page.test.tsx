import words from '@words'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import { DEFAULT_FILTERS } from './filters'
import { MapNotice, MapPage } from './map-page'
import { type ChosenLocation, countLine, Menu } from './menu'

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

const menu = {
  across: 10718,
  foldedHeight: 104,
  height: 0,
  moving: false,
  onFilterChange: () => {},
  outside: true,
  phone: false,
  reset: () => {},
  resize: () => {},
  toggle: () => {},
  total: 3298,
} as const

const location: ChosenLocation = {
  close: () => {},
  coordinates: { latitude: 49.248, longitude: -123.015 },
  count: {
    hidden: { action: 'Show it', line: 'One hidden.' },
    line: '0 crashes here match your filters',
    total: 0,
  },
  failed: false,
  linesFor: DEFAULT_FILTERS,
  name: { location: 0, municipality: 'Burnaby', name: 'Oak St and 1st Ave' },
  retry: () => {},
  showParking: () => {},
}

test('Location details take the place of the count in view and its notes', () => {
  const html = renderToStaticMarkup(
    <Menu
      {...menu}
      filters={{ ...DEFAULT_FILTERS, casualtyOnly: true }}
      folded={false}
      location={location}
    />,
  )
  expect(html).toContain('<h2>Oak St and 1st Ave</h2>')
  expect(html).toContain('Burnaby')
  expect(html).toContain(`aria-label="${words.map.details.close}"`)
  expect(html).toContain('<strong>0</strong><span> crashes here match your filters</span>')
  expect(html).toContain(words.filters.reset)
  expect(html).toContain('One hidden. <button')
  expect(html).toContain(`${words.map.details.approximate} ${words.map.details.danger}`)
  expect(html).not.toContain('in view')
  expect(html).not.toContain('across BC')
  expect(html).not.toContain(words.map.outside)
  expect(html).not.toContain(words.map.parking)
})

test('a chosen Location links to Street View in a new tab without a referrer', () => {
  const html = renderToStaticMarkup(
    <Menu {...menu} filters={DEFAULT_FILTERS} folded={false} location={location} />,
  )
  const link = html.match(/<a\b[^>]*>View on Google Street View<\/a>/)?.[0]
  expect(link).toContain(
    'href="https://www.google.com/maps/@?api=1&amp;map_action=pano&amp;viewpoint=49.248%2C-123.015"',
  )
  expect(link).toContain('target="_blank"')
  expect(link).toMatch(/rel="[^"]*\bnoreferrer\b[^"]*"/)
})

test('the details show their name once it loads, or say it failed', () => {
  const folded = { ...menu, filters: DEFAULT_FILTERS, folded: true }
  const loading = renderToStaticMarkup(
    <Menu {...folded} location={{ ...location, name: undefined }} />,
  )
  expect(loading).toContain(`<h2>${words.map.details.loading}</h2>`)
  expect(loading).not.toContain(words.filters.reset)
  const failed = renderToStaticMarkup(
    <Menu {...folded} location={{ ...location, failed: true, name: undefined }} phone />,
  )
  expect(failed).toContain('Place names didn&#x27;t load.')
  expect(failed).toContain(words.errors.retry)
  expect(failed).not.toContain('<h2>')
  expect(failed).toContain('class="place"')
})

test('the count says the crashes are loading, or that they failed with a way to try again', () => {
  const loading = renderToStaticMarkup(
    <Menu
      {...menu}
      crashLoad={{ failed: false, retry: () => {} }}
      filters={DEFAULT_FILTERS}
      folded={false}
      total={undefined}
    />,
  )
  expect(loading).toContain(`<div class="count" tabindex="-1">${words.loading.crashes}</div>`)
  expect(loading).not.toContain(words.errors.retry)

  const failed = renderToStaticMarkup(
    <Menu
      {...menu}
      crashLoad={{ failed: true, retry: () => {} }}
      filters={DEFAULT_FILTERS}
      folded={false}
      phone
      total={undefined}
    />,
  )
  expect(failed).toContain('The crashes didn&#x27;t load. Check your connection.')
  expect(failed).toContain(words.errors.retry)
  expect(failed).not.toContain(words.loading.crashes)
})

test('without WebGL the map says why it is missing, and nothing waits on the crashes', () => {
  const html = renderToStaticMarkup(<MapNotice problem="no-webgl" retry={() => {}} />)
  expect(html).toContain('WebGL is off or missing')
  expect(html).not.toContain(words.errors.retry)
  const background = renderToStaticMarkup(<MapNotice problem="background-map" retry={() => {}} />)
  expect(background).toContain('The background map didn&#x27;t load.')
  expect(background).toContain(words.errors.retry)
  expect(renderToStaticMarkup(<MapNotice retry={() => {}} />)).toBe(
    '<div aria-live="polite" class="map-notice"></div>',
  )
})

test('when the lights fail with a Location open, the details say so instead of its count', () => {
  const html = renderToStaticMarkup(
    <Menu
      {...menu}
      crashLoad={{ failed: true, retry: () => {} }}
      filters={DEFAULT_FILTERS}
      folded={false}
      location={location}
    />,
  )
  expect(html).toContain('The crashes didn&#x27;t load. Check your connection.')
  expect(html).toContain(words.errors.retry)
  expect(html).not.toContain(location.count.line)
})
