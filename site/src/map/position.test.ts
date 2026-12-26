import { afterEach, expect, test, vi } from 'vitest'

import { DEFAULT_FILTERS } from '../filters'
import { writeView } from '../links'
import { findPosition, followPosition } from './position'

afterEach(() => void vi.useRealTimers())

function geolocation(answer: (found: PositionCallback, failed: PositionErrorCallback) => void) {
  return { getCurrentPosition: vi.fn(answer) }
}

function at(latitude: number, longitude: number) {
  return geolocation((found) => found({ coords: { latitude, longitude } } as GeolocationPosition))
}

function refusing(code: number) {
  return geolocation((_, failed) => failed({ code } as GeolocationPositionError))
}

test('permission given finds the position, asking once', async () => {
  const given = at(49.28, -123.12)
  expect(await findPosition(given)).toEqual({ latitude: 49.28, longitude: -123.12 })
  expect(given.getCurrentPosition).toHaveBeenCalledOnce()
  expect(given.getCurrentPosition.mock.calls[0]).toHaveLength(3)
})

test('a refusal, no position, a timeout and no geolocation all fail', async () => {
  for (const code of [1, 2, 3]) expect(await findPosition(refusing(code))).toBe('failed')
  expect(await findPosition(undefined)).toBe('failed')
})

test('a question left unanswered gives up', async () => {
  vi.useFakeTimers()
  const found = findPosition(geolocation(() => {}))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await found).toBe('failed')
})

test('a position outside BC is not shown', async () => {
  expect(await findPosition(at(47.6, -122.33))).toBe('outside')
})

function fakeMap() {
  let start: (event: object) => void = () => {}
  return {
    getCenter: () => ({ lat: 49.28, lng: -123.12 }),
    getZoom: () => 15.5,
    move: (event: object) => start(event),
    on: (_: 'movestart', listener: (event: object) => void) => (start = listener),
  }
}

const link = (position: ReturnType<ReturnType<typeof followPosition>['link']>) =>
  writeView({ filters: DEFAULT_FILTERS, position })

test('the link holds no position from the button until the visitor moves the map', () => {
  const map = fakeMap()
  const position = followPosition(map)
  expect(link(position.link())).toContain('at=')

  position.cameFromVisitor()
  // The button's own flight, a tilt or the compass.
  map.move({})
  expect(position.link()).toBeUndefined()
  expect(link(position.link())).toBe('')

  map.move({ originalEvent: new Event('wheel') })
  expect(link(position.link())).toBe('?at=49.28,-123.12,15.5')
})

test('choosing a search result moves off the visitor’s position', () => {
  const map = fakeMap()
  const position = followPosition(map, true)
  expect(position.link()).toBeUndefined()
  map.move({ search: true })
  expect(position.link()).toBeDefined()
})
