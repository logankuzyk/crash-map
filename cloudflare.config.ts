// Cloudflare Workers static assets: files only, no Worker code. See docs/publishing.md.
// The files' headers are made by site/headers.ts.
//
// `cf` runs with npx, so its `defineConfig` isn't here to import. It checks this when it runs.
export default {
  worker: {
    assets: {
      // `/about` serves about.html, and `/about.html` redirects to `/about`.
      htmlHandling: 'auto-trailing-slash',
      notFoundHandling: '404-page',
    },
    compatibilityDate: '2026-12-17',
    // The first publish makes the DNS record and certificate.
    domains: ['crashes.logankuzyk.com'],
    name: 'crash-map',
    previewUrls: false,
    workersDev: false,
  },
}
