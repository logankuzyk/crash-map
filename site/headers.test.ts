import { expect, test } from 'vitest'

import { FIXED_NAMES, headersFile } from './headers'

/** The headers under one path of a `_headers` file. */
function rules(file: string, path: string): Record<string, string> {
  const block = file.split('\n\n').find((part) => part.split('\n')[0] === path)!
  return Object.fromEntries(
    block
      .trim()
      .split('\n')
      .slice(1)
      .map((line) => {
        const at = line.indexOf(':')
        return [line.slice(0, at).trim(), line.slice(at + 1).trim()]
      }),
  )
}

test('lets the page reach the background map on its other origin', () => {
  const policy = rules(headersFile('https://tiles.example/bc-20261224.pmtiles', []), '/*')[
    'Content-Security-Policy'
  ]

  expect(policy).toContain(
    "connect-src 'self' https://tiles.example https://cloudflareinsights.com",
  )
  expect(policy).toContain("script-src 'self' https://static.cloudflareinsights.com;")
  expect(policy).toContain("worker-src 'self' blob:")
  expect(policy).not.toContain('unsafe')
})

test('names no other origin when the map is on the site itself', () => {
  const policy = rules(headersFile('/background-map/bc.pmtiles', []), '/*')[
    'Content-Security-Policy'
  ]

  expect(policy).toContain("connect-src 'self' https://cloudflareinsights.com")
})

test('keeps each hashed file forever and leaves pages to be checked each time', () => {
  const file = headersFile('/background-map/bc.pmtiles', ['assets/app-1a2b.js'])

  expect(rules(file, '/assets/app-1a2b.js')).toEqual({
    'Cache-Control': 'public, max-age=31536000, immutable',
  })
  // Cloudflare's own default for everything else is `max-age=0, must-revalidate`, a missing
  // asset's 404 included.
  expect(rules(file, '/*')).not.toHaveProperty('Cache-Control')
  expect(file).not.toContain('/assets/*')
})

test('lets browsers keep the icons and link preview for a day', () => {
  const file = headersFile('/background-map/bc.pmtiles', [])

  for (const path of FIXED_NAMES) {
    expect(rules(file, path)).toEqual({ 'Cache-Control': 'public, max-age=86400' })
  }
})

test('fails the build rather than lose rules past Cloudflare’s limit', () => {
  const assets = Array.from({ length: 96 }, (_, i) => `assets/${i}.js`)

  expect(() => headersFile('/background-map/bc.pmtiles', assets)).toThrow(/96 assets/)
})

test('asks browsers to be careful, and still lets the site ask where you are', () => {
  const headers = rules(headersFile('/background-map/bc.pmtiles', []), '/*')

  expect(headers['X-Content-Type-Options']).toBe('nosniff')
  expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
  expect(headers['Permissions-Policy']).toContain('geolocation=(self)')
})
