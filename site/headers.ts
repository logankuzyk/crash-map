// The `_headers` file Cloudflare reads from the build. It is made here, not kept as a file, so the
// Content-Security-Policy always names the origin the site was built to read the map from.
import type { Plugin } from 'vite'

// Cloudflare reads no more rules than this.
const MAX_RULES = 100

/** Files in site/public. Their names never change, so browsers keep them a day, not forever. */
export const FIXED_NAMES = [
  '/apple-touch-icon.png',
  '/favicon.ico',
  '/icon.svg',
  '/link-preview.jpg',
]

/** `assets` are the built files whose names carry a hash of their contents. */
export function headersFile(backgroundMapUrl: string, assets: string[]): string {
  // A relative address is the site's own origin.
  const map = URL.canParse(backgroundMapUrl) ? [new URL(backgroundMapUrl).origin] : []
  // The two Cloudflare hosts are for Web Analytics, which Cloudflare adds to the published pages.
  const policy = [
    "default-src 'self'",
    "script-src 'self' https://static.cloudflareinsights.com",
    "style-src 'self'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    ['connect-src', "'self'", ...map, 'https://cloudflareinsights.com'].join(' '),
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')

  // One rule a file, not `/assets/*`: that would also tell browsers to keep the 404 for a file
  // this version doesn't have, which a visitor can hit while a publish is spreading.
  if (assets.length + FIXED_NAMES.length >= MAX_RULES) {
    throw new Error(`${assets.length} assets need more _headers rules than Cloudflare allows.`)
  }
  const forever = assets.map(
    (name) => `\n/${name}\n  Cache-Control: public, max-age=31536000, immutable\n`,
  )
  const aDay = FIXED_NAMES.map((path) => `\n${path}\n  Cache-Control: public, max-age=86400\n`)

  return `/*
  Content-Security-Policy: ${policy}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: geolocation=(self), camera=(), microphone=(), payment=(), usb=()
${[...aDay, ...forever].join('')}`
}

export function headers(backgroundMapUrl: string): Plugin {
  return {
    apply: 'build',
    generateBundle: {
      // After Vite has added the CSS and the other files.
      handler(_, bundle) {
        const assets = Object.keys(bundle).filter((name) => name.startsWith('assets/'))
        this.emitFile({
          fileName: '_headers',
          source: headersFile(backgroundMapUrl, assets.sort()),
          type: 'asset',
        })
      },
      order: 'post',
    },
    name: 'headers',
  }
}
