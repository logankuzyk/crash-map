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

const VISITOR = { latitude: 49.28, longitude: -123.12 }

function fakeMap() {
  let start: (event: object) => void = () => {}
  const center = { lat: 49.28, lng: -123.12 }
  return {
    center,
    getCenter: () => center,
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

  position.cameFromVisitor(VISITOR)
  // The button's own flight, a tilt or the compass.
  map.move({})
  expect(position.link()).toBeUndefined()
  expect(link(position.link())).toBe('')

  // Zooming leaves the visitor in the middle.
  map.move({ originalEvent: new Event('wheel') })
  expect(position.link()).toBeUndefined()

  map.center.lat = 49.29
  expect(link(position.link())).toBe('?at=49.29,-123.12,15.5')
  // Coming back later is their own choice.
  map.center.lat = 49.28
  expect(position.link()).toBeDefined()
})

test('the flight to the visitor gives nothing away on its way there', () => {
  const map = fakeMap()
  const position = followPosition(map)
  map.center.lat = 50
  position.cameFromVisitor(VISITOR)
  map.move({})
  expect(position.link()).toBeUndefined()
})

test('choosing a search result moves off the visitor’s position', () => {
  const map = fakeMap()
  const position = followPosition(map, VISITOR)
  expect(position.link()).toBeUndefined()
  map.move({ search: true })
  expect(position.link()).toBeDefined()
})
