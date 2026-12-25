import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import fixture from '../fixtures/data/edition.json'
import { About } from './about'

const edition = {
  ...fixture,
  defaultView: { ...fixture.defaultView, crashesByYear: [7, 11, 9] },
  firstYear: 2021,
  lastYear: 2023,
  years: [2021, 2022, 2023],
}

test('compares the default view in 2021 with the last year of the Edition', () => {
  const html = renderToStaticMarkup(<About edition={edition} tagline="About the map" />)

  expect(html).toContain('The opening view has 22% fewer crashes in 2021 than in 2023.')
})

test('skips the comparison when the Edition does not include 2021', () => {
  const html = renderToStaticMarkup(<About edition={fixture} tagline="About the map" />)

  expect(html).not.toContain('2021')
})

test('skips the comparison when 2021 is the last year', () => {
  const html = renderToStaticMarkup(
    <About edition={{ ...edition, lastYear: 2021, years: [2021] }} tagline="About the map" />,
  )

  expect(html).not.toContain('2021 may be different')
})

test.each([7, 6])('rejects a last-year count of %s when 2021 had 7 crashes', (lastYearCount) => {
  expect(() =>
    renderToStaticMarkup(
      <About
        edition={{
          ...edition,
          defaultView: { ...edition.defaultView, crashesByYear: [7, 11, lastYearCount] },
        }}
        tagline="About the map"
      />,
    ),
  ).toThrow('2021 must have fewer default-view crashes than 2023')
})
