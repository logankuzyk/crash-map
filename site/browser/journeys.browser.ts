// The main journeys, to show the site as a whole still works. The rules have unit tests.
import AxeBuilder from '@axe-core/playwright'
import { test as base, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'

import { readCrashes } from '../src/crashes.ts'
import { fill } from '../src/words-shape.ts'
import { readWords } from '../words-file.ts'

const words = readWords()
const { filters, map, search } = words

// A Location in the made-up fixture.
const place = { at: '49.123451,-123.234561', name: 'SE 28th Ave and Kite Lane' }

/** Fails a test on any console error, uncaught error or request to another site. */
const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ baseURL, page }, use) => {
      const errors: string[] = []
      page.on('console', (message) => {
        if (message.type() !== 'error') return
        const text = `${message.text()} ${message.location().url}`
        // There is no background map file here, and the site does without one.
        // The second is how its reader says so, with no address.
        if (!/bc\.pmtiles|Bad response code: 404/.test(text)) errors.push(text)
      })
      page.on('pageerror', (error) => errors.push(String(error)))
      await page.route(
        (url) => url.origin !== new URL(baseURL!).origin,
        (route) => {
          errors.push(`Request to ${route.request().url()}`)
          return route.abort()
        },
      )
      await use(errors)
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})

/** The text on screen, not the copy a screen reader is told. */
function shown(page: Page, text: RegExp | string) {
  return page.getByText(text).and(page.locator(':not([aria-live])')).first()
}

/** The count of Crashes in view, which appears once they have loaded. How many are in view
 * depends on the window's shape. */
function loaded(page: Page) {
  const message = fill(map.count, { count: 'N', first_year: 2024, last_year: 2025 })
  return shown(page, new RegExp(message.replace('N', '\\d+')))
}

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map(({ help, id, nodes }) => ({ at: nodes[0]!.target, help, id }))).toEqual([])
}

test('the desktop panel floats clear of the map controls and folds in place', async ({
  isMobile,
  page,
}) => {
  test.skip(isMobile)
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  const panel = page.getByRole('complementary')
  for (const [width, size] of [
    [761, 360],
    [1024, 360],
    [1440, 480],
    [1920, 640],
    [2560, 640],
  ] as const) {
    await page.setViewportSize({ height: 860, width })
    await expect.poll(() => panel.boundingBox()).toEqual({ height: 828, width: size, x: 16, y: 16 })
    await expect(page.locator('.colour-key')).toHaveCSS('left', `${size + 26}px`)
    for (const selector of ['.attribution', '.map-controls']) {
      await expect
        .poll(async () => (await page.locator(selector).boundingBox())?.x)
        .toBeGreaterThan(size + 16)
    }
  }
  const searchBox = page.getByRole('combobox')
  const { x, y } = (await searchBox.boundingBox())!
  await page.getByRole('button', { name: map.fold }).click()
  await expect(searchBox).toBeVisible()
  expect(await searchBox.boundingBox()).toMatchObject({ x, y })
  await page.getByRole('button', { name: map.open }).click()
  expect(await searchBox.boundingBox()).toMatchObject({ x, y })
})

test('opens the map, filters it and resets', async ({ isMobile, page }) => {
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  await expectAccessible(page)

  if (isMobile) await page.getByRole('button', { exact: true, name: filters.button }).click()
  const pedestrian = page.getByRole('button', { exact: true, name: filters.involvement.pedestrian })
  await pedestrian.click()
  await expect(pedestrian).toHaveAttribute('aria-pressed', 'true')
  await expect(shown(page, fill(map.across, { count: 6 }))).toBeVisible()
  await expect(page).toHaveURL(/involved=pedestrian/)

  await page.getByRole('button', { name: filters.reset }).click()
  await expect(pedestrian).toHaveAttribute('aria-pressed', 'false')
  await expect(page).not.toHaveURL(/involved/)
})

test('searches for a Location, then closes it', async ({ page }) => {
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  await page.getByRole('combobox', { name: search.prompt }).fill('Kite Lane')
  await page.getByRole('option', { name: place.name }).click()

  const heading = page.getByRole('heading', { name: place.name })
  await expect(heading).toBeVisible()
  await page.getByRole('button', { exact: true, name: map.details.close }).click()
  await expect(heading).toBeHidden()
})

test('opens a link, and picks its Location on the map', async ({ isMobile, page }) => {
  await page.goto(`/?involved=pedestrian&at=${place.at},16&flat=1&place=${place.at}`)
  const heading = page.getByRole('heading', { name: place.name })
  await expect(heading).toBeVisible()
  // The link's filter is on, and a phone's sheet is up to show both.
  await expect(
    page.getByRole('button', { exact: true, name: filters.involvement.pedestrian }),
  ).toHaveAttribute('aria-pressed', 'true')

  await page.keyboard.press('Escape')
  await expect(heading).toBeHidden()

  // The link put the Location in the middle of what the menu leaves.
  await page.goto(`/?at=${place.at},16&flat=1`)
  await expect(loaded(page)).toBeVisible()
  if (!isMobile) {
    await page.setViewportSize({ height: 860, width: 1920 })
    await expect(page.locator('.maplibregl-canvas')).toHaveCSS('width', '1920px')
    await expect(page.locator('.colour-key')).toHaveCSS('left', '666px')
    // Folding uncovers more map. It doesn't move it.
    await page.getByRole('button', { name: map.fold }).click()
    await expect(page.locator('.colour-key')).toHaveCSS('left', '326px')
  }
  const { height, width } = page.viewportSize()!
  const sheet = isMobile && (await page.getByRole('dialog', { name: map.sheet }).boundingBox())
  await page.mouse.click(sheet ? width / 2 : (width + 656) / 2, sheet ? sheet.y / 2 : height / 2)
  await expect(heading).toBeVisible()
})

async function holdRequest(page: Page, url: RegExp) {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(url, async (route) => {
    await held
    await route.continue()
  })
  return release
}

test('starts the background map without waiting for crashes or downloading a separate worker', async ({
  page,
}) => {
  const worker = page.waitForEvent('worker')
  const header = page.waitForRequest(/bc\.pmtiles/)
  const device = page.waitForRequest(/webgl-device-.*\.js/)
  const crashes = page.waitForRequest(/crashes.*\.gz/)
  const release = await holdRequest(page, /crashes.*\.gz/)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await Promise.all([header, crashes, device])
  expect((await worker).url()).toMatch(/^blob:/)
  await expect(loaded(page)).toBeHidden()
  release()
  await expect(loaded(page)).toBeVisible()
})

test('keeps the map still when the panel folds before the crashes arrive', async ({
  isMobile,
  page,
}) => {
  test.skip(isMobile)
  await page.setViewportSize({ height: 860, width: 1920 })
  const arrive = await holdRequest(page, /crashes.*\.gz/)
  await page.goto(`/?at=${place.at},16&flat=1`)
  // The map has opened, with the panel still wide.
  await expect(page.getByRole('button', { name: words.location.use })).toBeVisible()
  await page.getByRole('button', { name: map.fold }).click()
  await expect(page.locator('.panel')).toHaveCSS('width', '300px')
  // Folded, its width doesn't follow the window's. Only the window's own middle moves.
  await page.setViewportSize({ height: 860, width: 1200 })
  await expect(page.locator('.maplibregl-canvas')).toHaveCSS('width', '1200px')
  await page.getByRole('button', { name: map.open }).click()
  await expect(page.locator('.panel')).toHaveCSS('width', '400px')
  await expect(loaded(page)).toBeHidden()
  arrive()
  await expect(loaded(page)).toBeVisible()
  // The count comes just before the lights do.
  await expect(async () => {
    await page.mouse.click((1920 + 656) / 2 - (1920 - 1200) / 2, 430)
    await expect(page.getByRole('heading', { name: place.name })).toBeVisible({ timeout: 500 })
  }).toPass({ timeout: 5000 })
})

test('goes to About and back', async ({ page }) => {
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  await page.getByRole('link', { exact: true, name: map.about }).click()
  await expect(page.getByRole('heading', { name: words.about.heading })).toBeVisible()
  await expectAccessible(page)

  await page.goBack()
  await expect(loaded(page)).toBeVisible()

  await page.goForward()
  await page.getByRole('link', { exact: true, name: words.site.open_map }).click()
  await expect(loaded(page)).toBeVisible()
})

test('shows the not-found page for a wrong address', async ({ errors, page }) => {
  const response = await page.goto('/nothing-here')
  expect(response!.status()).toBe(404)
  await expect(page.getByRole('heading', { name: words.not_found.title })).toBeVisible()
  await expectAccessible(page)
  // The browser reports the 404 itself as a console error.
  expect(errors.splice(0)).toHaveLength(1)

  await page.getByRole('main').getByRole('link').click()
  await expect(loaded(page)).toBeVisible()
})

for (const offset of [30, 36, 54]) {
  test(`chooses a Location ${offset}px above its base in 3D`, async ({ isMobile, page }) => {
    // Exercise the first click while deck.gl is still starting.
    const release = offset === 36 ? await holdRequest(page, /webgl-device-.*\.js/) : undefined
    await page.goto(`/?at=${place.at},16&tilt=55`)
    await expect(loaded(page)).toBeVisible()
    // The six-Crash column rises 43px. At 30px up, miss the left edge by 6px with a mouse, 12px by touch.
    const beside = offset === 30 ? (isMobile ? 19 : 13) : 0
    const { height, width } = page.viewportSize()!
    const sheet = isMobile && (await page.getByRole('dialog', { name: map.sheet }).boundingBox())
    if (sheet) await page.touchscreen.tap(width / 2 - beside, sheet.y / 2 - offset)
    else {
      const panel = (await page.getByRole('complementary').boundingBox())!
      // Perspective tips the column a few pixels away from the centre of the canvas.
      await page.mouse.click((width + panel.x + panel.width) / 2 + 5 - beside, height / 2 - offset)
    }
    release?.()
    await expect(page.getByRole('heading', { name: place.name })).toBeVisible()
  })
}

test('an old wide link stops at BC and stays there through a drag and resize', async ({
  isMobile,
  page,
}) => {
  await page.goto('/?at=54,-125,3')
  await expect(loaded(page)).toBeVisible()
  const position = () => new URL(page.url()).searchParams.get('at')
  const zoom = () => Number(position()?.split(',')[2])
  await expect.poll(zoom).toBe(isMobile ? 3.37 : 4.51)
  const at = position()
  const { height, width } = page.viewportSize()!
  await page.mouse.move(width * 0.8, height / 2)
  await page.mouse.wheel(0, 1500)
  await page.mouse.down()
  await page.mouse.move(width * 0.5, height * 0.4, { steps: 5 })
  await page.mouse.up()
  // Flush the address waiting for the last movement to settle.
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  expect(position()).toBe(at)

  await page.setViewportSize(isMobile ? { height: 390, width: 844 } : { height: 1080, width: 1920 })
  if (isMobile) {
    await expect.poll(zoom).toBeCloseTo(2.8, 1)
  } else {
    await expect.poll(zoom).toBe(5.12)
    await page.getByRole('button', { name: map.fold }).click()
    await expect.poll(zoom).toBeGreaterThan(5.12)
    await page.getByRole('button', { name: map.open }).click()
    await expect.poll(zoom).toBe(5.12)
  }
})

test('a BC Highlight fits the province after a close-up', async ({ isMobile, page }) => {
  await page.goto('/?at=49,-123,15')
  await expect(loaded(page)).toBeVisible()
  await page.getByRole('combobox').click()
  await page.getByRole('option', { name: /Animal crashes in BC/ }).click()
  await expect(page).toHaveURL(isMobile ? /at=[^&]+,-126\.565,3\.37/ : /at=[^&]+,-126\.565,4\.51/)
})

function at(page: Page) {
  return new URL(page.url()).searchParams.get('at')?.split(',').map(Number)
}

test('dragging east and reopening the address keeps the same middle', async ({
  isMobile,
  page,
}) => {
  test.skip(isMobile)
  await page.setViewportSize({ height: 900, width: 1440 })
  await page.goto('/?at=49.6,-117,7')
  await expect(loaded(page)).toBeVisible()
  for (let i = 0; i < 3; i++) {
    await page.mouse.move(1300, 400)
    await page.mouse.down()
    await page.mouse.move(650, 400, { steps: 6 })
    await page.mouse.up()
  }
  await expect.poll(() => at(page)?.[1]).toBeGreaterThan(-117)
  const dragged = page.url()
  await page.reload()
  await expect(loaded(page)).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  expect(page.url()).toBe(dragged)
})

for (const [city, lat, lng, view] of [
  ['Victoria', 48.4284, -123.3656, '48.6,-123.3656,6'],
  ['Vancouver', 49.25, -123.1, '54,-125,3'],
] as const) {
  test(`tapping a ${city} Location brings it above the half-open sheet`, async ({
    isMobile,
    page,
  }) => {
    test.skip(!isMobile)
    // Move the fixture's first Location to the city under test.
    await page.route(/crashes.*\.gz/, async (route) => {
      const bytes = Uint8Array.from(gunzipSync(await readFile('site/fixtures/data/crashes.bin.gz')))
      const { latitudes, longitudes } = await readCrashes(bytes.buffer)
      // Keep the other lights clear of the tap even at the lowest zoom.
      longitudes.fill(-130_000_000, 1)
      longitudes[0] = lng * 1e6
      latitudes[0] = lat * 1e6
      await route.fulfill({ body: Buffer.from(bytes) })
    })
    await page.goto(`/?at=${view}`)
    await expect(loaded(page)).toBeVisible()
    const sheet = page.getByRole('dialog', { name: map.sheet })
    const middle = (await sheet.boundingBox())!.y / 2
    const y = (latitude: number) =>
      (Math.asinh(Math.tan((latitude * Math.PI) / 180)) * 512 * 2 ** at(page)![2]!) / (2 * Math.PI)
    // The details can make the folded sheet taller, so this gives an upper bound on y.
    const locationY = () => middle + y(at(page)![0]!) - y(lat)
    await expect(async () => {
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
      const [, longitude, zoom] = at(page)!
      const x = 195 + ((lng - longitude!) * 512 * 2 ** zoom!) / 360
      await page.touchscreen.tap(x, locationY())
      await expect(page.getByRole('heading', { name: place.name })).toBeVisible({ timeout: 500 })
    }).toPass({ timeout: 5000 })
    await expect.poll(async () => (await sheet.boundingBox())!.y).toBeCloseTo(422, 0)
    await expect(page).toHaveURL(/place=/)
    await expect.poll(locationY).toBeLessThan(422 - 40)
  })
}

test('changing the folded sheet during a flight still reaches the second Location', async ({
  isMobile,
  page,
}) => {
  test.skip(!isMobile)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ height: 390, width: 844 })
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  async function choose(name: string) {
    const box = page.getByRole('combobox')
    await box.click()
    await box.fill('')
    await page.getByRole('option', { name }).click()
    // Both fixture suggestions share a name. Simulate the row changing height during the second flight.
    if (name === 'Most crashes anywhere')
      await page.locator('.sheet-first-row').evaluate((el) => {
        el.style.height = '68px'
      })
    await expect.poll(() => at(page)?.[2], { timeout: 8000 }).toBe(15.5)
  }
  await choose('Most crashes in Juniper Bay')
  await page.mouse.move(500, 110)
  for (let i = 0; i < 25; i++) await page.mouse.wheel(0, 900)
  await expect.poll(() => at(page)?.[2]).toBeLessThan(3)
  await choose('Most crashes anywhere')
})
