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
  // How far west of the centre the uncovered middle is, as beside the desktop menu.
  const offset = { lng: 0 }
  return {
    center,
    getCenter: () => center,
    getMiddle: () => ({ lat: center.lat, lng: center.lng + offset.lng }),
    getZoom: () => 15.5,
    move: (event: object) => start(event),
    offset,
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
  // Zooming out and in again can end on them without them meaning to say so.
  map.center.lat = 49.281
  expect(position.link()).toBeUndefined()
})

test('zooming out about the centre keeps the visitor out of the link', () => {
  const map = fakeMap()
  const position = followPosition(map)
  position.cameFromVisitor(VISITOR)
  // Zoomed far out, the uncovered middle is kilometres west of the visitor.
  map.offset.lng = -0.2
  map.move({ originalEvent: new Event('keydown') })
  expect(position.link()).toBeUndefined()

  map.center.lat = 49.4
  expect(position.link()?.longitude).toBeCloseTo(-123.32)
})

test('the flight to the visitor gives nothing away on its way there', () => {
  const map = fakeMap()
  const position = followPosition(map)
  map.center.lat = 50
  position.cameFromVisitor(VISITOR)
  map.move({})
  expect(position.link()).toBeUndefined()
})

test('a search moves off the visitor’s position, unless it ends beside them', () => {
  const map = fakeMap()
  const position = followPosition(map)
  position.cameFromVisitor(VISITOR)
  map.move({ search: true })
  expect(position.link()).toBeUndefined()

  map.center.lat = 49.4
  expect(position.link()).toBeDefined()
})

test('opening the map again keeps the visitor out of the link', () => {
  const map = fakeMap()
  const position = followPosition(map, { moved: true, visitor: VISITOR })
  expect(position.link()).toBeUndefined()
})
