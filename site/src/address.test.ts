import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { followAddress, readAddress, SETTLE } from './address'
import { DEFAULT_FILTERS } from './filters'
import { writeView } from './links'

const page = new URL('https://example.test/')
const replaceState = vi.fn((_state: unknown, _title: string, url: string) => {
  page.href = new URL(url, page).href
})

beforeEach(() => {
  page.href = 'https://example.test/'
  replaceState.mockClear()
  vi.useFakeTimers()
  vi.stubGlobal('window', { location: page })
  vi.stubGlobal('history', { replaceState, state: null })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const position = { latitude: 49.28, longitude: -123.12, zoom: 14 }

test('writes once the view has settled, without adding to the history', () => {
  let zoom = 10
  const address = followAddress(() =>
    writeView({ filters: DEFAULT_FILTERS, position: { ...position, zoom } }),
  )
  for (; zoom < 14; zoom++) {
    address.soon()
    vi.advanceTimersByTime(SETTLE - 1)
  }
  expect(replaceState).not.toHaveBeenCalled()

  vi.advanceTimersByTime(1)
  expect(replaceState).toHaveBeenCalledOnce()
  expect(page.search).toBe('?at=49.28,-123.12,14')
  // Nothing has changed since.
  address.soon()
  vi.advanceTimersByTime(SETTLE)
  expect(replaceState).toHaveBeenCalledOnce()
})

test('stays under Safari’s limit of 100 replacements in 30 seconds', () => {
  expect(30_000 / SETTLE).toBeLessThan(100)
})

test('leaving the page writes what is still waiting, and only that', () => {
  const address = followAddress(() => '?casualty=1')
  address.flush()
  expect(replaceState).not.toHaveBeenCalled()
  address.soon()
  address.flush()
  expect(page.search).toBe('?casualty=1')
  vi.advanceTimersByTime(SETTLE)
  expect(replaceState).toHaveBeenCalledOnce()
})

test.each(['?utm_source=x', '?', '#elsewhere', '?at=999,999,999'])(
  'cleans %s from the Default view’s address',
  (junk) => {
    page.href = `https://example.test/${junk}`
    followAddress(() => '').soon()
    vi.advanceTimersByTime(SETTLE)
    expect(page.href).toBe('https://example.test/')
  },
)

test('a position that must be left out does not leave the old one behind', () => {
  page.search = '?casualty=1&at=49.28,-123.12,14&turn=30&tilt=40&place=49.281347,-123.099687'
  // As after “Use my location”: the map has no position for the link.
  followAddress(() =>
    writeView({
      filters: { ...DEFAULT_FILTERS, casualtyOnly: true },
      location: { latitude: 49.281347, longitude: -123.099687 },
      tilt: 40,
      turn: 30,
    }),
  ).soon()
  vi.advanceTimersByTime(SETTLE)
  expect(page.search).toBe('?casualty=1&place=49.281347,-123.099687')
})

test('reads nothing from the Default view, or from a link that only asks for it', () => {
  for (const query of ['', '?at=1,2,3', '?utm_source=x', '?turn=30']) {
    page.search = query
    expect(readAddress([2024])).toBeUndefined()
  }
  page.search = '?flat=1'
  expect(readAddress([2024])).toEqual({ filters: DEFAULT_FILTERS, flat: true })
})
