import { expect, test, vi } from 'vitest'

import { crashLoader } from './crash-load'

const settle = () => new Promise((resolve) => setTimeout(resolve))

test('only one try runs at a time, and what it brings is shown once', async () => {
  const get = vi.fn(() => Promise.resolve('crashes'))
  const show = vi.fn()
  const loader = crashLoader(get, show, () => {})
  loader.load()
  loader.load()
  await settle()
  loader.load()
  await settle()
  expect(get).toHaveBeenCalledTimes(1)
  expect(show).toHaveBeenCalledExactlyOnceWith('crashes')
})

test('a failed download can be tried again', async () => {
  const get = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('crashes')
  const show = vi.fn()
  const fail = vi.fn()
  const loader = crashLoader(get, show, fail)
  loader.load()
  await settle()
  expect(fail).toHaveBeenCalledExactlyOnceWith(new Error('offline'), false)
  loader.load()
  await settle()
  expect(show).toHaveBeenCalledExactlyOnceWith('crashes')
})

test('an error while showing is a failure too, and nothing is shown twice', async () => {
  const get = vi.fn(() => Promise.resolve('crashes'))
  const show = vi.fn(() => {
    throw new Error('no lights')
  })
  const fail = vi.fn()
  const loader = crashLoader(get, show, fail)
  loader.load()
  await settle()
  expect(fail).toHaveBeenCalledExactlyOnceWith(new Error('no lights'), true)
  loader.load()
  await settle()
  expect(show).toHaveBeenCalledTimes(1)
})

test('a stopped loader neither shows nor fails', async () => {
  let reject = (_: Error) => {}
  const get = vi
    .fn()
    .mockReturnValueOnce(Promise.resolve('crashes'))
    .mockReturnValueOnce(new Promise((_, no) => (reject = no)))
  const show = vi.fn()
  const fail = vi.fn()
  const first = crashLoader(get, show, fail)
  first.load()
  first.stop()
  const second = crashLoader(get, show, fail)
  second.load()
  second.stop()
  reject(new Error('offline'))
  await settle()
  expect(show).not.toHaveBeenCalled()
  expect(fail).not.toHaveBeenCalled()
})
