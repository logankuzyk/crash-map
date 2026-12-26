import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import { CrashGraph } from './crash-graph'

const years = [2021, 2022]

function graph(count: number, period?: 'months' | 'years') {
  return renderToStaticMarkup(
    <CrashGraph
      counts={{
        byMonth: [Uint32Array.of(count, ...Array<number>(11).fill(0)), new Uint32Array(12)],
        byYear: Uint32Array.of(count, 0),
      }}
      onPeriodChange={() => {}}
      period={period}
      selectedYears={[2022]}
      years={years}
    />,
  )
}

test('the automatic interval counts all years before applying the Year filter', () => {
  expect(graph(299)).toContain('2021: 299')
  const monthly = graph(300)
  expect(monthly).toContain('Jan 2021: 300')
  expect(monthly).toContain('Dec 2022: 0')
  expect(monthly.match(/data-off="true"/g)).toHaveLength(13)
  expect(monthly).toContain('Numbers for 2021 may be affected by the pandemic.')
})

test('the period switch can override the automatic interval', () => {
  expect(graph(0, 'months')).toContain('Jan 2021: 0')
  expect(graph(300, 'years')).toContain('2021: 300')
  expect(graph(300, 'years')).not.toContain('Jan 2021')
})
