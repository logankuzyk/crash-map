import words from '@words'
import { expect, test } from 'vitest'

import { checkWords, fill } from './words-shape'

/** The real words with one message changed, or removed when `text` is undefined. */
function changed(path: string, text: string | undefined) {
  const copy = structuredClone(words) as unknown as Record<string, unknown>
  const keys = path.split('.')
  const last = keys.pop()!
  let section = copy
  for (const key of keys) section = section[key] as Record<string, unknown>
  section[last] = text
  return copy
}

test('words.toml has every message', () => {
  expect(checkWords(words)).toEqual(words)
})

test.each([
  ['site.tagline', undefined, 'site.tagline is missing'],
  ['site.tagline', ' ', 'site.tagline is missing'],
  ['site.tagine', 'A new one', 'site.tagine isn’t a message'],
  ['search.outside_city', 'Nothing in {town}.', 'can’t fill in {town}'],
  ['search.outside_city', 'Nothing there.', 'has lost its {city}'],
  ['search.outside_city', 'Nothing in {city.', 'has a stray { or }'],
  ['site.name', 'BC {crashes}', 'can’t fill in {crashes}'],
  ['about.credits.licence', 'ICBC’s [licence] (https://icbc.com)', 'needs 1 [words]'],
  ['about.credits.licence', 'ICBC’s [licence](https://icbc.com/{page})', 'can’t fill in {page}'],
])('rejects %s as %j', (path, text, mistake) => {
  expect(() => checkWords(changed(path, text))).toThrow(mistake)
})

test('fills in what the site counts, and nothing it doesn’t have', () => {
  expect(fill('{crashes} of {whole}', { crashes: 1, whole: '2,000' })).toBe('1 of 2,000')
  expect(() => fill('{crashes}', {})).toThrow('{crashes}')
})
