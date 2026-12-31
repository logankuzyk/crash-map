import { expect, test } from 'vitest'

import { CRASH_COLOURS } from './colours'

test('the selection ring uses Nord orange in dark mode and Nord red in light mode', () => {
  expect(CRASH_COLOURS.dark.ring).toEqual([208, 135, 112])
  expect(CRASH_COLOURS.light.ring).toEqual([191, 97, 106])
})
