import words from '@words'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import fixture from '../fixtures/data/edition.json'
import { About } from './about'
import { fill } from './words-shape'

const edition = {
  ...fixture,
  defaultView: { ...fixture.defaultView, crashesByYear: [7, 11, 9] },
  firstYear: 2021,
  lastYear: 2023,
  years: [2021, 2022, 2023],
}

test('compares the default view in 2021 with the last year of the Edition', () => {
  const html = renderToStaticMarkup(<About edition={edition} words={words} />)

  expect(html).toContain(fill(words.about.reading.pandemic.text, { last_year: 2023, share: '22%' }))
})

test('skips the comparison when the Edition does not include 2021', () => {
  const html = renderToStaticMarkup(<About edition={fixture} words={words} />)

  expect(html).not.toContain(words.about.reading.pandemic.lead)
})

test('skips the comparison when 2021 is the last year', () => {
  const html = renderToStaticMarkup(
    <About edition={{ ...edition, lastYear: 2021, years: [2021] }} words={words} />,
  )

  expect(html).not.toContain(words.about.reading.pandemic.lead)
})

test.each([7, 6])('rejects a last-year count of %s when 2021 had 7 crashes', (lastYearCount) => {
  expect(() =>
    renderToStaticMarkup(
      <About
        edition={{
          ...edition,
          defaultView: { ...edition.defaultView, crashesByYear: [7, 11, lastYearCount] },
        }}
        words={words}
      />,
    ),
  ).toThrow('2021 must have fewer default-view crashes than 2023')
})

test('links back to the map', () => {
  const html = renderToStaticMarkup(<About edition={fixture} words={words} />)

  expect(html).toContain(`<a href="/">${words.site.open_map}</a>`)
})
