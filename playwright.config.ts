// The browser tests: the main journeys, on a production build of the made-up fixture, in the
// Chrome already installed. Nothing is downloaded.
import { defineConfig } from '@playwright/test'

const port = 4364
// Its own build, so `dist/` keeps whatever was built from the real data.
const build = '--outDir ../node_modules/.cache/browser-site'

export default defineConfig({
  forbidOnly: !!process.env.CI,
  outputDir: 'node_modules/.cache/browser-results',
  projects: [
    { name: 'desktop', use: { viewport: { height: 800, width: 1280 } } },
    {
      name: 'phone',
      use: { hasTouch: true, isMobile: true, viewport: { height: 844, width: 390 } },
    },
  ],
  testDir: 'site/browser',
  testMatch: '*.browser.ts',
  use: {
    baseURL: `http://localhost:${port}`,
    channel: 'chrome',
    colorScheme: 'dark',
    contextOptions: { reducedMotion: 'reduce' },
    // WebGL in software, for machines without a graphics card.
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: `vite build ${build} && vite preview ${build} --port ${port} --strictPort`,
    env: {
      // The default address, where there is no file: neither here nor in CI.
      BACKGROUND_MAP_URL: '',
      CRASH_MAP_DATA: 'site/fixtures',
      CRASH_MAP_SITE_DATA: 'site/fixtures/data',
    },
    url: `http://localhost:${port}`,
  },
})
