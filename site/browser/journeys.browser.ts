// The main journeys, to show the site as a whole still works. The rules have unit tests.
import AxeBuilder from '@axe-core/playwright'
import { test as base, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'

import { readCrashes } from '../src/crashes.ts'
import { BACKGROUND, CRASH_COLOURS } from '../src/map/colours.ts'
import { fill } from '../src/words-shape.ts'
import { readWords } from '../words-file.ts'

const words = readWords()
const { filters, map, search } = words

const siteLink = 'https://crashes.logankuzyk.com/'
const siteShareText = `BC Crash Map
Explore five years of crashes reported to ICBC, corner by corner.

${siteLink}`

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

test('the desktop panel meets the window edges and folds in place', async ({ isMobile, page }) => {
  test.skip(isMobile)
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  const panel = page.getByRole('complementary')
  const key = page.locator('.colour-key')
  const credit = page.locator('.attribution')
  const controls = page.locator('.map-controls')
  const heading = panel.getByRole('heading', { name: words.site.name })
  const searchBox = page.getByRole('combobox')
  const fold = panel.getByRole('button', { name: map.fold })
  const open = panel.getByRole('button', { name: map.open })
  for (const [width, size] of [
    [761, 360],
    [1280, 1280 / 3],
    [1440, 480],
    [1920, 640],
    [2560, 640],
  ] as const) {
    await page.setViewportSize({ height: 800, width })
    const panelWidth = (await panel.boundingBox())!.width
    expect(panelWidth).toBeCloseTo(size, 1)
    await expect
      .poll(() => panel.boundingBox())
      .toEqual({
        height: 800,
        width: panelWidth,
        x: 0,
        y: 0,
      })
    await expect(panel).toHaveCSS('border-width', '0px 1px 0px 0px')
    await expect.poll(async () => (await key.boundingBox())!.x - panelWidth).toBeCloseTo(10, 1)
    expect((await controls.boundingBox())!.x).toBeGreaterThan(panelWidth)

    const headingPosition = (await heading.boundingBox())!
    const searchPosition = (await searchBox.boundingBox())!
    await fold.click()
    await expect(open).toBeVisible()
    const folded = (await panel.boundingBox())!
    expect(folded).toMatchObject({ width: 300, x: 0, y: 0 })
    expect(folded.height).toBeLessThan(800)
    await expect(panel).toHaveCSS('border-width', '0px 1px 1px 0px')
    expect(await heading.boundingBox()).toMatchObject({
      x: headingPosition.x,
      y: headingPosition.y,
    })
    expect(await searchBox.boundingBox()).toMatchObject({
      x: searchPosition.x,
      y: searchPosition.y,
    })
    await expect.poll(async () => (await key.boundingBox())!.x - folded.width).toBeCloseTo(10, 1)
    const foldedCredit = (await credit.boundingBox())!.x
    expect(foldedCredit).toBeGreaterThanOrEqual(folded.width + 210)
    if (width === 761) expect(foldedCredit).toBe(folded.width + 210)

    await open.click()
    await expect(fold).toBeVisible()
    expect(await heading.boundingBox()).toEqual(headingPosition)
    expect(await searchBox.boundingBox()).toEqual(searchPosition)
    const openCredit = (await credit.boundingBox())!.x
    expect(openCredit).toBeGreaterThanOrEqual(panelWidth + 210)
    if (width === 761) expect(openCredit).toBe(panelWidth + 210)
  }
})

test('the desktop title and tagline stay put when the map starts', async ({ isMobile, page }) => {
  test.skip(isMobile)
  let start = () => {}
  const held = new Promise<void>((resolve) => (start = resolve))
  await page.route(/\/assets\/.+\.js$/, async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/', { waitUntil: 'commit' })
  const title = page.getByRole('heading', { name: words.site.name })
  const tagline = page.getByText(words.site.tagline, { exact: true })
  try {
    await expect(title).toBeVisible()
    await expect(tagline).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const titleAt = (await title.boundingBox())!
    const taglineAt = (await tagline.boundingBox())!
    expect(titleAt).toMatchObject({ x: 16, y: 14 })

    start()
    await expect(loaded(page)).toBeVisible()
    expect(await title.boundingBox()).toMatchObject({ x: titleAt.x, y: titleAt.y })
    expect(await tagline.boundingBox()).toEqual(taglineAt)
  } finally {
    start()
  }
})

test('the desktop panel keeps its background when folded in either theme', async ({
  isMobile,
  page,
}) => {
  test.skip(isMobile)
  for (const colorScheme of ['light', 'dark'] as const) {
    await test.step(colorScheme, async () => {
      await page.emulateMedia({ colorScheme })
      await page.goto('/')
      await expect(loaded(page)).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
      const panel = page.getByRole('complementary')
      const foldButton = panel.getByRole('button', { name: map.fold })
      await expect(foldButton).toBeVisible()
      const background = await panel.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      )
      await foldButton.click()
      await expect(panel.getByRole('button', { name: map.open })).toBeVisible()
      await expect(panel).toHaveCSS('background-color', background)
    })
  }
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

test('ranks Locations before names arrive, retries names, and opens a row', async ({
  context,
  isMobile,
  page,
}) => {
  await page.route(/crashes.*\.gz/, async (route) => {
    const bytes = Uint8Array.from(gunzipSync(await readFile('site/fixtures/data/crashes.bin.gz')))
    const { counts, firstGroup, longitudes } = await readCrashes(bytes.buffer)
    // Give six Locations the same count, including Blocks.
    for (let i = 4; i <= 9; i++) counts[firstGroup[i]!] = 4
    // On desktop the first tied Location starts near the right edge and drops out after zooming.
    if (!isMobile) longitudes[4] = -123_169_561
    await route.fulfill({ body: Buffer.from(bytes) })
  })
  let namesRequests = 0
  let fail = () => {}
  const held = new Promise<void>((resolve) => (fail = resolve))
  await context.route(/names.*\.gz/, async (route) => {
    if (++namesRequests > 1) return route.continue()
    await held
    await route.fulfill({ body: '{}' })
  })
  await page.goto('/?at=49.132,-123.234561,12&flat=1')
  await expect(loaded(page)).toBeVisible()
  const ranking = page.getByRole('region', { name: map.ranked.title })
  const grip = page.getByRole('button', { name: map.resize })
  const filtersButton = page.getByRole('button', { exact: true, name: filters.button })
  if (isMobile) {
    await expect(ranking).toBeHidden()
    expect(namesRequests).toBe(0)
    const { width, x, y } = (await grip.boundingBox())!
    const finger = await context.newCDPSession(page)
    const touch = { x: x + width / 2, y: y + 12 }
    await finger.send('Input.dispatchTouchEvent', { touchPoints: [touch], type: 'touchStart' })
    const up = { ...touch, y: touch.y - 230 }
    await finger.send('Input.dispatchTouchEvent', { touchPoints: [up], type: 'touchMove' })
    // Holding still before letting go: a flick could open the sheet all the way.
    await page.waitForTimeout(200)
    await finger.send('Input.dispatchTouchEvent', {
      touchPoints: [{ ...up, y: up.y - 1 }],
      type: 'touchMove',
    })
    await finger.send('Input.dispatchTouchEvent', { touchPoints: [], type: 'touchEnd' })
    await expect(ranking).toBeInViewport()
  }

  await expect(ranking.getByRole('button', { name: map.ranked.loading })).toHaveCount(5)
  await expect(ranking.locator('.ranked-count')).toHaveText(['6', '4', '4', '4', '4'])
  await expect(ranking.locator('.ranked-place')).toHaveText(['1', '2', '2', '2', '2'])
  await expect(ranking.getByText(fill(map.ranked.tied, { count: 2, crashes: 4 }))).toBeVisible()
  fail()
  await expect(ranking.getByText(words.errors.place_names)).toBeVisible()
  await expect(
    page.locator('[aria-live]').filter({ hasText: words.errors.place_names }),
  ).toHaveCount(1)
  // The failure isn't heard again with the next count.
  const heard = page.locator('[aria-live]').filter({ hasText: words.errors.place_names })
  const parking = page.getByRole('switch', { name: filters.include_parking })
  await parking.click()
  await expect(heard).toHaveCount(0)
  await expect(ranking.getByText(words.errors.place_names)).toBeAttached()
  await parking.click()
  await expect(loaded(page)).toBeVisible()
  await ranking.getByRole('button', { name: words.errors.retry }).click()
  const first = ranking.getByRole('button', {
    name: fill(map.ranked.row, { count: 6, municipality: 'Juniper Bay', name: place.name }),
  })
  await expect(first).toBeVisible()
  await expectAccessible(page)

  const casualty = page.getByRole('switch', { name: filters.casualty_only })
  if (isMobile) {
    const firstYear = page.getByRole('button', { exact: true, name: '2024' })
    await filtersButton.tap()
    await expect(firstYear).toBeInViewport()
    await expect(ranking).not.toBeInViewport()
    // Moving the map folds the sheet away.
    const finger = await context.newCDPSession(page)
    await finger.send('Input.dispatchTouchEvent', {
      touchPoints: [{ x: 150, y: 200 }],
      type: 'touchStart',
    })
    for (const x of [160, 170, 180])
      await finger.send('Input.dispatchTouchEvent', {
        touchPoints: [{ x, y: 200 }],
        type: 'touchMove',
      })
    await finger.send('Input.dispatchTouchEvent', { touchPoints: [], type: 'touchEnd' })
    await expect(ranking).toBeHidden()
    await filtersButton.tap()
    await expect(firstYear).toBeInViewport()
    await expect(ranking).not.toBeInViewport()
    // On a tall sheet the filters can't reach the top, and the button still folds it.
    await grip.press('End')
    await page
      .locator('.sheet-scroll')
      .evaluate((scroll) => scroll.scrollTo(0, scroll.scrollHeight))
    await filtersButton.tap()
    await expect(ranking).toBeHidden()
    await filtersButton.tap()
    await expect(firstYear).toBeInViewport()
  }
  await casualty.click()
  await expect(ranking).toBeHidden()
  await casualty.click()
  await expect(first).toBeVisible()

  if (isMobile) {
    await first.tap()
    // The sheet stays open on the Location's details.
    await expect(page.getByText(map.details.approximate)).toBeVisible()
  } else {
    // The second row's Location changes as the map zooms, while the button stays focused.
    const second = ranking.getByRole('button').nth(1)
    const before = await second.getAttribute('aria-label')
    await second.focus()
    const canvas = page.locator('.maplibregl-canvas')
    const box = (await canvas.boundingBox())!
    const panel = (await page.getByRole('complementary').boundingBox())!
    await page.mouse.move((box.width + panel.x + panel.width) / 2, box.height / 2)
    await page.mouse.wheel(0, -500)
    await expect(second).not.toHaveAttribute('aria-label', before!)
    await expect(second).toBeFocused()
    await first.focus()
    await page.keyboard.press('Enter')
  }
  await expect(page.getByRole('heading', { name: place.name })).toBeVisible()
  await expect(ranking).toBeHidden()
})

test('lists Locations with one Crash', async ({ isMobile, page }) => {
  test.skip(isMobile, 'The list is the same in the sheet.')
  await page.route(/crashes.*\.gz/, async (route) => {
    const bytes = Uint8Array.from(gunzipSync(await readFile('site/fixtures/data/crashes.bin.gz')))
    const { counts, firstGroup } = await readCrashes(bytes.buffer)
    counts.fill(0)
    // One Location with three Crashes, and six with one.
    for (let i = 4; i <= 10; i++) counts[firstGroup[i]!] = i === 4 ? 3 : 1
    await route.fulfill({ body: Buffer.from(bytes) })
  })
  await page.goto('/?at=49.132,-123.234561,12&flat=1')
  const ranking = page.getByRole('region', { name: map.ranked.title })
  await expect(ranking.locator('.ranked-count')).toHaveText(['3', '1', '1', '1', '1'])
  await expect(ranking.getByText(fill(map.ranked.tied_single, { count: 2 }))).toBeVisible()
  await expect(ranking.getByRole('button', { name: /: 1 crash$/ })).toHaveCount(4)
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

test('opens Street View for an Intersection and a Block from the keyboard', async ({
  context,
  isMobile,
  page,
}) => {
  const googleRequests: string[] = []
  const isGoogle = (url: URL) => /(^|\.)google\.com$/.test(url.hostname)
  context.on('request', (request) => {
    if (isGoogle(new URL(request.url()))) googleRequests.push(request.url())
  })
  await context.route(isGoogle, (route) => route.fulfill({ body: 'Street View' }))
  if (isMobile) await page.setViewportSize({ height: 568, width: 320 })
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  const streetView = page.getByRole('link', { name: 'View on Google Street View' })
  const share = page.getByRole('button', { name: words.share.location })
  await expect(streetView).toHaveCount(0)

  for (const { at, name, query } of [
    { ...place, query: 'Kite Lane' },
    { at: '49.1249,-123.234561', name: /101–199 Kite Lane/, query: '151 Kite Lane' },
  ]) {
    await page.getByRole('combobox', { name: search.prompt }).fill(query)
    await page.getByRole('option', { name }).click()
    const href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${at.replace(',', '%2C')}`
    await expect(streetView).toHaveAttribute('href', href)
    const filtersButton = page.getByRole('button', { exact: true, name: filters.button })
    await expect(share).toBeInViewport()
    await (isMobile ? filtersButton : share).focus()
    await page.keyboard.press('Tab')
    await expect(streetView).toBeFocused()
    await expect(streetView).toBeInViewport()

    if (isMobile) {
      const linkBox = (await streetView.boundingBox())!
      expect(linkBox.x).toBeGreaterThanOrEqual(0)
      expect(linkBox.x + linkBox.width).toBeLessThanOrEqual(320)
      for (const control of [share, filtersButton]) {
        const box = (await control.boundingBox())!
        expect(box.x + box.width <= linkBox.x || box.y + box.height <= linkBox.y).toBe(true)
      }
      expect(
        await streetView.evaluate((link) => {
          const sheet = link.closest('.sheet-body')!
          return (
            sheet.scrollWidth === sheet.clientWidth &&
            document.documentElement.scrollWidth === window.innerWidth
          )
        }),
      ).toBe(true)
    }

    expect(googleRequests).toEqual([])
    const opened = page.waitForEvent('popup')
    await page.keyboard.press('Enter')
    const popup = await opened
    await expect(popup).toHaveURL(href)
    expect(googleRequests).toEqual([href])
    googleRequests.length = 0
    await popup.close()

    await streetView.focus()
    await page.keyboard.press('Escape')
    await expect(streetView).toHaveCount(0)
    await expect(page.locator('.count')).toBeFocused()
  }
})

for (const [width, height] of [
  [320, 568],
  [667, 375],
] as const) {
  test(`a chosen Location leaves the credit and filters in reach at ${width} by ${height}`, async ({
    isMobile,
    page,
  }) => {
    test.skip(!isMobile)
    await page.setViewportSize({ height, width })
    await page.goto(`/?at=${place.at},16&place=${place.at}`)
    await expect(page.getByRole('heading', { name: place.name })).toBeVisible()
    const button = page.getByRole('button', { exact: true, name: filters.button })
    const credit = page.locator('.sheet .attribution')
    const scroll = page.locator('.sheet-scroll')
    if ((await button.getAttribute('aria-expanded')) === 'true') await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    await expect(credit).toBeInViewport({ ratio: 0.9 })
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    await expect(credit).toBeInViewport({ ratio: 0.9 })
    await expect.poll(async () => (await scroll.boundingBox())?.height ?? 0).toBeGreaterThan(20)
  })
}

test('shows and announces a Location fact once, and hides it with filters', async ({ page }) => {
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  const searchBox = page.getByRole('combobox', { name: search.prompt })
  const live = page.locator('span[aria-atomic="true"][aria-live="polite"]')
  const count = fill(map.details.count, { count: 6, first_year: 2024, last_year: 2025 })
  const line =
    '6 of 6 crashes here involved a pedestrian: 100%, compared with 1% across the rest of Juniper Bay.'
  await searchBox.fill('Kite Lane')
  await page.getByRole('option', { name: place.name }).click()
  await expect(shown(page, line)).toBeVisible()
  await expect(live).toHaveText(
    `${fill(map.details.heard, { line: count, municipality: 'Juniper Bay', name: place.name })}. ${line}`,
  )
  await expect(page.locator('.location-lines svg')).toHaveAttribute('aria-hidden', 'true')

  const parking = page.getByRole('switch', { name: filters.include_parking })
  await parking.click()
  await expect(page.locator('.location-lines')).toHaveCount(0)
  await expect(live).not.toContainText(line)
  await parking.click()
  await expect(shown(page, line)).toBeVisible()

  await page.getByRole('button', { name: filters.involvement.pedestrian }).click()
  await expect(page.locator('.location-lines')).toHaveCount(0)
  await page.getByRole('button', { name: filters.reset }).click()
  await expect(shown(page, line)).toBeVisible()

  await searchBox.fill('Bramble Path')
  await page.getByRole('option', { name: 'Bramble Path and Tern Way' }).click()
  await expect(page.getByRole('heading', { name: 'Bramble Path and Tern Way' })).toBeVisible()
  await expect(page.locator('.location-lines')).toHaveCount(0)
})

test('keeps the Municipality rank with the current Location count', async ({ context, page }) => {
  await page.route(/crashes.*\.gz/, async (route) => {
    const bytes = Uint8Array.from(gunzipSync(await readFile('site/fixtures/data/crashes.bin.gz')))
    const { counts } = await readCrashes(bytes.buffer)
    counts[0] = counts[1] = 6
    counts[3] = 12
    await route.fulfill({ body: Buffer.from(bytes) })
  })
  // Replies arrive after the count is ready to be heard, so an old rank would be heard with it.
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      override set onmessage(hear: (event: MessageEvent) => void) {
        super.onmessage = (event) => setTimeout(() => hear(event), 400)
      }
    }
  })
  let namesRequests = 0
  await context.route(/names.*\.gz/, async (route) => {
    namesRequests++
    const names = JSON.parse(
      gunzipSync(await readFile('site/fixtures/data/names.json.gz')).toString(),
    )
    names.standout[0] = ['pedestrian', 12, 12, 0.01]
    await route.fulfill({ json: names })
  })
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  const searchBox = page.getByRole('combobox', { name: search.prompt })
  await searchBox.fill('Kite Lane')
  const option = page.getByRole('option', { name: place.name })
  await expect(option).toBeVisible()

  const live = page.locator('span[aria-atomic="true"][aria-live="polite"]')
  const announcements: string[] = []
  await page.exposeFunction('recordAnnouncement', (text: string) => {
    if (text.startsWith(place.name)) announcements.push(text)
  })
  await live.evaluate((node) => {
    const record = Reflect.get(window, 'recordAnnouncement') as (text: string) => void
    new MutationObserver(() => {
      if (node.textContent) record(node.textContent)
    }).observe(node, {
      childList: true,
      subtree: true,
    })
  })

  await option.click()
  const lines = page.locator('.location-lines p')
  const fact =
    '12 of 12 crashes here involved a pedestrian: 100%, compared with 1% across the rest of Juniper Bay.'
  const tied = 'Tied for most crashes in Juniper Bay.'
  await expect(lines).toHaveText([tied, fact])
  const count = fill(map.details.count, { count: 12, first_year: 2024, last_year: 2025 })
  const heard = (line: string) =>
    fill(map.details.heard, { line, municipality: 'Juniper Bay', name: place.name })
  await expect(live).toHaveText(`${heard(count)}. ${tied} ${fact}`)

  // The card changes in place, with no moment without it.
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (!document.querySelector('.location-lines')) document.body.dataset.gap = ''
    }).observe(document.body, { childList: true, subtree: true })
  })
  await page.getByRole('switch', { name: filters.include_parking }).click()
  const filtered = 'Most crashes in Juniper Bay that match your filters.'
  await expect(lines).toHaveText([filtered])
  const filteredCount = fill(map.details.filtered, { count: 13 })
  const filteredAnnouncement = `${heard(filteredCount)}. ${filtered}`
  await expect(live).toHaveText(filteredAnnouncement)
  await expect(page.locator('body')).not.toHaveAttribute('data-gap')

  await page.getByRole('button', { name: filters.involvement.motorcycle }).click()
  const zero = heard(fill(map.details.filtered, { count: 0 }))
  await expect(live).toHaveText(zero)
  await expect(lines).toHaveCount(0)
  await expect
    .poll(() => announcements)
    .toEqual([`${heard(count)}. ${tied} ${fact}`, filteredAnnouncement, zero])
  expect(namesRequests).toBe(1)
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
    await expect(page.locator('.colour-key')).toHaveCSS('left', '650px')
    // Folding uncovers more map. It doesn't move it.
    await page.getByRole('button', { name: map.fold }).click()
    await expect(page.locator('.colour-key')).toHaveCSS('left', '310px')
  }
  const { height, width } = page.viewportSize()!
  const sheet = isMobile && (await page.getByRole('dialog', { name: map.sheet }).boundingBox())
  await page.mouse.click(sheet ? width / 2 : (width + 640) / 2, sheet ? sheet.y / 2 : height / 2)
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
    await page.mouse.click((1920 + 640) / 2 - (1920 - 1200) / 2, 430)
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

test('the desktop cursor follows clickable Locations', async ({ isMobile, page }) => {
  test.skip(isMobile)
  await page.goto(`/?at=${place.at},16&tilt=55`)
  await expect(loaded(page)).toBeVisible()
  const canvas = page.locator('.maplibregl-canvas')
  const panel = (await page.getByRole('complementary').boundingBox())!
  const { height, width } = page.viewportSize()!
  const x = (width + panel.x + panel.width) / 2 + 5
  const y = height / 2

  await page.mouse.move(x, y - 30)
  await expect(canvas).toHaveCSS('cursor', 'pointer')
  await page.mouse.move(x + 140, y)
  await expect(canvas).toHaveCSS('cursor', 'grab')
  await page.mouse.move(x, y - 54)
  await expect(canvas).toHaveCSS('cursor', 'pointer')
  await page.mouse.move(x + 140, y)
  await expect(canvas).toHaveCSS('cursor', 'grab')
  // Beyond the column's click tolerance, but close enough to click its light on the ground.
  await page.mouse.move(x + 19, y)
  await expect(canvas).toHaveCSS('cursor', 'pointer')
  await page.mouse.move(x + 140, y)
  await expect(canvas).toHaveCSS('cursor', 'grab')

  await page.mouse.move(x, y - 30)
  await expect(canvas).toHaveCSS('cursor', 'pointer')
  await page.getByRole('radio', { name: map.flat }).hover()
  await expect(canvas).toHaveCSS('cursor', 'grab')

  await page.mouse.move(x, y - 30)
  await expect(canvas).toHaveCSS('cursor', 'pointer')
  await page.mouse.down()
  await page.mouse.move(x + 30, y - 30)
  await expect(canvas).toHaveCSS('cursor', 'grabbing')
  await page.mouse.up()
})

test('the desktop cursor agrees with a click, and survives leaving the window', async ({
  isMobile,
  page,
}) => {
  test.skip(isMobile)
  await page.goto(`/?at=${place.at},16&tilt=55`)
  await expect(loaded(page)).toBeVisible()
  const canvas = page.locator('.maplibregl-canvas')
  const panel = (await page.getByRole('complementary').boundingBox())!
  const { height, width } = page.viewportSize()!
  const x = (width + panel.x + panel.width) / 2 + 5
  const y = height / 2
  await page.mouse.move(x, y - 30)
  await expect(canvas).toHaveCSS('cursor', 'pointer')

  // Coming back to the window sends no pointer event until the pointer moves.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await expect(canvas).toHaveCSS('cursor', 'pointer')

  // The map moves away and back under a still pointer.
  await canvas.press('ArrowRight')
  await expect(canvas).toHaveCSS('cursor', 'grab')
  await canvas.press('ArrowLeft')
  await expect(canvas).toHaveCSS('cursor', 'pointer')

  await page.mouse.click(x, y - 30)
  await expect(page.getByRole('heading', { name: place.name })).toBeVisible()
})

test('the flat map refreshes the cursor under a still pointer', async ({ isMobile, page }) => {
  test.skip(isMobile)
  await page.goto(`/?at=${place.at},16&flat=1`)
  await expect(loaded(page)).toBeVisible()
  const canvas = page.locator('.maplibregl-canvas')
  const panel = (await page.getByRole('complementary').boundingBox())!
  const { height, width } = page.viewportSize()!
  await page.mouse.move((width + panel.x + panel.width) / 2, height / 2)
  await expect(canvas).toHaveCSS('cursor', 'pointer')

  const filter = page.getByRole('button', { exact: true, name: filters.involvement.motorcycle })
  await filter.press('Space')
  await expect(filter).toHaveAttribute('aria-pressed', 'true')
  await expect(canvas).toHaveCSS('cursor', 'grab')
  await filter.press('Space')
  await expect(canvas).toHaveCSS('cursor', 'pointer')

  await canvas.press('ArrowRight')
  await expect(canvas).toHaveCSS('cursor', 'grab')
})

test('an old wide link stops at BC and stays there through a drag and resize', async ({
  isMobile,
  page,
}) => {
  await page.goto('/?at=54,-125,3')
  await expect(loaded(page)).toBeVisible()
  const position = () => new URL(page.url()).searchParams.get('at')
  const zoom = () => Number(position()?.split(',')[2])
  await expect.poll(zoom).toBe(isMobile ? 3.37 : 4.54)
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
    await expect.poll(zoom).toBe(5.14)
    await page.getByRole('button', { name: map.fold }).click()
    await expect.poll(zoom).toBeGreaterThan(5.14)
    await page.getByRole('button', { name: map.open }).click()
    await expect.poll(zoom).toBe(5.14)
  }
})

test('a BC Highlight fits the province after a close-up', async ({ isMobile, page }) => {
  await page.goto('/?at=49,-123,15')
  await expect(loaded(page)).toBeVisible()
  await page.getByRole('combobox').click()
  await page.getByRole('option', { name: /Animal crashes in BC/ }).click()
  await expect(page).toHaveURL(isMobile ? /at=[^&]+,-126\.565,3\.37/ : /at=[^&]+,-126\.565,4\.54/)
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

/** Opens a link to `place` with every other light 150px to its east, and notes when each of the
 * two first shows. Returns the milliseconds between them. `press` presses the map as soon as the first one does. */
async function watchLights(page: Page, query: string, zoom: number, press = false) {
  const [lat, lng] = place.at.split(',').map(Number) as [number, number]
  await page.route(/crashes.*\.gz/, async (route) => {
    const bytes = Uint8Array.from(gunzipSync(await readFile('site/fixtures/data/crashes.bin.gz')))
    const { latitudes, longitudes } = await readCrashes(bytes.buffer)
    latitudes.fill(lat * 1e6).set([lat * 1e6])
    longitudes.fill((lng + (150 * 360) / (512 * 2 ** zoom)) * 1e6).set([lng * 1e6])
    await route.fulfill({ body: Buffer.from(bytes) })
  })
  await preserveMapPixels(page)
  await page.addInitScript((press) => {
    // deck.gl starts slowly without a graphics card. Slow the page's clock, so most of the
    // opening is still to come.
    const now = performance.now.bind(performance)
    performance.now = () => now() / 3
    const shown: (number | undefined)[] = []
    const dark: number[] = []
    const copy = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
    function look() {
      const map = document.querySelector<HTMLCanvasElement>('.maplibregl-canvas')
      const menu = document.querySelector('.sheet, .panel')
      if (map?.width && menu) {
        const { right, top } = menu.getBoundingClientRect()
        const phone = innerWidth < 500
        const x = phone ? innerWidth / 2 : (innerWidth + right) / 2
        const y = phone ? top / 2 : innerHeight / 2
        const scale = map.width / map.clientWidth
        for (const i of [0, 1]) {
          copy.drawImage(map, (x + 150 * i) * scale, y * scale, 1, 1, 0, 0, 1, 1)
          const [r, g, b, a] = copy.getImageData(0, 0, 1, 1).data
          if (!a) continue
          const light = r! + g! + b!
          dark[i] ??= light
          if (light > dark[i]! + 60) shown[i] ??= performance.now()
        }
        if (press && shown[0] && !shown[1]) {
          press = false
          map.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
        }
      }
      Object.assign(window, { shown })
      requestAnimationFrame(look)
    }
    look()
  }, press)
  await page.goto(query)
  const times = () => page.evaluate(() => (window as unknown as { shown: number[] }).shown)
  await expect.poll(async () => (await times()).filter(Boolean).length, { timeout: 12_000 }).toBe(2)
  const [first, last] = await times()
  return last! - first!
}

test.describe('the opening from a link', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })

  for (const [name, query, zoom] of [
    ['lights', `/?at=${place.at},16&flat=1`, 16],
    ['columns', `/?at=${place.at},16&tilt=0`, 16],
    ['a Location', `/?place=${place.at}&flat=1`, 15.5],
  ] as const) {
    test(`spreads ${name} out from its position`, async ({ isMobile, page }) => {
      // On a phone, a Location's details move the sheet this measures from.
      test.skip(isMobile && name === 'a Location')
      expect(await watchLights(page, query, zoom)).toBeGreaterThan(1000)
    })
  }

  test('ends when the map is pressed', async ({ page }) => {
    expect(await watchLights(page, `/?at=${place.at},16&flat=1`, 16, true)).toBeLessThan(800)
  })
})

test('a link shows every light at once with reduced motion', async ({ page }) => {
  expect(await watchLights(page, `/?at=${place.at},16&flat=1`, 16)).toBeLessThan(300)
})

test('shares a Location from the keyboard even when search has text and copying is refused', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined })
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => Promise.reject(new DOMException('', 'NotAllowedError')) },
    })
  })
  await page.goto(`/?place=${place.at}`)
  const trigger = page.getByRole('button', { name: words.share.location })
  await expect(trigger).toBeVisible()
  await page.getByRole('combobox').fill('private search text')
  await trigger.press('Enter')

  const preview = page.getByRole('dialog', { name: words.share.location })
  await expect(preview).toBeVisible()
  await expect(preview).toContainText(place.name)
  await expect(preview).toContainText(`https://crashes.logankuzyk.com/?place=${place.at}`)
  await expect(preview).not.toContainText('private search text')
  const copy = preview.getByRole('button', { exact: true, name: words.share.copy })
  await expect(copy).toBeFocused()
  await copy.press('Enter')
  await expect(preview.getByRole('status')).toHaveText(words.share.copy_failed)
  expect(await page.evaluate(() => getSelection()?.toString())).toContain(place.name)
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(page.getByRole('heading', { name: place.name })).toBeVisible()
})

test('uses native sharing on a phone and offers the preview if native sharing fails', async ({
  isMobile,
  page,
}) => {
  test.skip(!isMobile)
  await page.addInitScript(() => {
    let cancelled = false
    Object.defineProperty(navigator, 'share', {
      value: async (data: ShareData) => {
        document.body.dataset.shared = data.text
        if (cancelled) throw new DOMException('', 'NotAllowedError')
        cancelled = true
        throw new DOMException('', 'AbortError')
      },
    })
  })
  await page.goto('/?involved=cyclist')
  const trigger = page.getByRole('button', { name: 'Share this map' })
  const preview = page.getByRole('dialog', { name: words.share.site })
  await trigger.click()
  await expect(page.locator('body')).toHaveAttribute('data-shared', siteShareText)
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(preview).toBeHidden()
  await trigger.click()
  await expect(preview).toBeVisible()
  expect(await preview.locator('.share-text').textContent()).toBe(siteShareText)
})

test('dragging across the shared text leaves the sheet still', async ({ isMobile, page }) => {
  test.skip(!isMobile, 'only a phone has the sheet')
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined })
  })
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  await page.getByRole('button', { name: words.share.site }).click()
  const text = page.getByRole('dialog', { name: words.share.site }).locator('.share-text')
  const sheet = page.locator('.sheet')
  await expect(text).toBeVisible()
  const top = (await sheet.boundingBox())!.y
  const { height, width, x, y } = (await text.boundingBox())!
  await page.mouse.move(x + 14, y + height - 20)
  await page.mouse.down()
  await page.mouse.move(x + width / 2, y + 20, { steps: 8 })
  expect((await sheet.boundingBox())!.y).toBe(top)
  await page.mouse.up()
  expect(await page.evaluate(() => getSelection()?.toString())).toContain(
    'crashes reported to ICBC',
  )
})

for (const involved of ['', '&involved=cyclist']) {
  test(`copies the generic share and plain link ${involved ? 'with' : 'without'} filters`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { value: undefined })
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text: string) => {
            document.body.dataset.copied = text
          },
        },
      })
    })
    await page.goto(`/?at=${place.at},16${involved}`)
    await page.getByRole('button', { name: 'Share this map' }).click()
    const preview = page.getByRole('dialog', { name: 'Share this map' })
    await expect(preview.getByRole('heading', { name: 'Share this map' })).toBeVisible()
    expect(await preview.locator('.share-text').textContent()).toBe(siteShareText)
    await preview.getByRole('button', { exact: true, name: words.share.copy }).click()
    await expect(preview.getByRole('status')).toHaveText(words.share.copied)
    await expect(page.locator('body')).toHaveAttribute('data-copied', siteShareText)
    await preview.getByRole('button', { name: words.share.copy_link }).click()
    await expect(preview.getByRole('status')).toHaveText(words.share.link_copied)
    await expect(page.locator('body')).toHaveAttribute('data-copied', siteLink)
    if (involved) await expect(page).toHaveURL(/[?&]involved=cyclist(?:&|$)/)
  })
}

test('follows the device live until the visitor chooses a theme', async ({ errors, page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(`/?place=${place.at}&at=${place.at},16&flat=1`)
  const root = page.locator('html')
  const chosen = page.getByRole('heading', { name: place.name })
  const searchBox = page.getByRole('combobox')
  await expect(chosen).toBeVisible()
  await expect(root).toHaveCSS('color-scheme', 'light')
  await searchBox.fill('unfinished search')
  const key = page.locator('.colour-ramp')
  const lightRamp = await key.evaluate((element) => element.style.background)
  await expect(page).toHaveURL(/\?at=49\.12345,[^&]+&flat=1&place=/)
  const address = page.url()
  const keyBottom = await page.locator('.colour-key').evaluate((element) => element.style.bottom)

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await expect.poll(() => key.evaluate((element) => element.style.background)).not.toBe(lightRamp)
  await expect(searchBox).toBeFocused()
  await expect(searchBox).toHaveValue('unfinished search')

  const useLight = page.getByRole('button', { name: map.use_light })
  await useLight.press('Enter')
  const useDark = page.getByRole('button', { name: map.use_dark })
  await expect(useDark).toBeFocused()
  await expect(useDark).not.toHaveAttribute('aria-pressed', /.+/)
  await expect(root).toHaveCSS('color-scheme', 'light')
  await expect.poll(() => key.evaluate((element) => element.style.background)).toBe(lightRamp)
  await expect(chosen).toBeVisible()
  expect(await page.locator('.colour-key').evaluate((element) => element.style.bottom)).toBe(
    keyBottom,
  )
  await expect(searchBox).toHaveValue('unfinished search')
  await expect(page).toHaveURL(address)

  await page.emulateMedia({ colorScheme: 'light' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(root).toHaveCSS('color-scheme', 'light')
  for (const path of ['/about', '/page-not-found']) {
    const response = await page.goto(path)
    if (path === '/page-not-found') {
      expect(response?.status()).toBe(404)
      const missing = errors.findIndex(
        (message) => message.endsWith(path) && message.includes('404'),
      )
      if (missing !== -1) errors.splice(missing, 1)
    }
    await expect(root).toHaveCSS('color-scheme', 'light')
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#eceff4')
    await expectAccessible(page)
  }
  await page.goto(address)
  await expect(useDark).toBeVisible()
})

test('light mode covers the filtered map, Location and Share preview', async ({
  isMobile,
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }))
  await page.goto(`/?involved=pedestrian&at=${place.at},16&flat=1&place=${place.at}`)
  await expect(page.getByRole('heading', { name: place.name })).toBeVisible()
  await expectAccessible(page)
  const preview = page.getByRole('dialog', { name: words.share.location })
  await page.getByRole('button', { name: words.share.location }).click()
  await expect(preview).toBeVisible()
  await expectAccessible(page)
  await expect(preview).toContainText(/https:\/\/crashes\.logankuzyk\.com\/\?/)
  await expect(preview).not.toContainText(/theme=/)
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()
  if (isMobile) {
    await page.setViewportSize({ height: 720, width: 320 })
    await page.locator('html').evaluate((element) => (element.style.fontSize = '200%'))
  }
  const toggle = page.getByRole('button', { name: map.use_dark })
  const others = page.locator('.map-controls').getByRole('button')
  await expect(toggle).toBeInViewport()
  const box = (await toggle.boundingBox())!
  expect(box.width).toBeGreaterThanOrEqual(44)
  expect(box.height).toBeGreaterThanOrEqual(44)
  for (const other of await others.all()) {
    if ((await other.getAttribute('aria-label')) === map.use_dark) continue
    const neighbour = (await other.boundingBox())!
    expect(
      box.x + box.width <= neighbour.x ||
        neighbour.x + neighbour.width <= box.x ||
        box.y + box.height <= neighbour.y ||
        neighbour.y + neighbour.height <= box.y,
    ).toBe(true)
  }
  await toggle.press('Enter')
  await expect(page.getByRole('button', { name: map.use_light })).toBeFocused()
  await expect(page).toHaveURL(/involved=pedestrian/)
})

test('uses the device with blocked or invalid theme storage', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/about')
  await page.evaluate(() => localStorage.setItem('crash-map-theme', 'paper'))
  await page.reload()
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
  await page.addInitScript(() => {
    Object.defineProperty(Storage.prototype, 'getItem', {
      value: () => {
        throw new DOMException('', 'SecurityError')
      },
    })
    Object.defineProperty(Storage.prototype, 'setItem', {
      value: () => {
        throw new DOMException('', 'SecurityError')
      },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: map.use_dark }).press('Enter')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
})

async function preserveMapPixels(page: Page) {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext as (...args: unknown[]) => unknown
    // Lets the map's pixels be read at any time.
    HTMLCanvasElement.prototype.getContext = function (this: unknown, type: string, options) {
      return getContext.call(this, type, { ...options, preserveDrawingBuffer: true })
    } as typeof HTMLCanvasElement.prototype.getContext
  })
}

test('the selection ring is hidden by its column and stays whole on the flat map', async ({
  isMobile,
  page,
}) => {
  // Keep the centre fixed while comparing the map with and without the ring.
  test.skip(isMobile)
  await page.emulateMedia({ colorScheme: 'light' })
  await preserveMapPixels(page)
  const oneCrash = { at: '49.1309,-123.234561', name: '10A Rd and W 4th Ave' }
  for (const [location, zoom, view] of [
    [place, 16, 'turn=25&tilt=50'],
    [place, 16, 'flat=1'],
    [oneCrash, 17, 'tilt=0'],
  ] as const) {
    await page.goto(`/?at=${location.at},${zoom}&${view}&place=${location.at}`)
    const heading = page.getByRole('heading', { name: location.name })
    await expect(heading).toBeVisible()
    const pixels = () =>
      page.locator('.maplibregl-canvas').evaluate(async (element) => {
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
        const canvas = element as HTMLCanvasElement
        const { right } = document.querySelector('.panel')!.getBoundingClientRect()
        const x = (innerWidth + right) / 2
        const y = innerHeight / 2
        const scale = canvas.width / canvas.clientWidth
        const copy = new OffscreenCanvas(5, 60).getContext('2d')!
        copy.drawImage(
          canvas,
          (x - 2) * scale,
          (y - 30) * scale,
          5 * scale,
          60 * scale,
          0,
          0,
          5,
          60,
        )
        return Array.from(copy.getImageData(0, 0, 5, 60).data)
      })
    let selected: number[] = []
    await expect
      .poll(async () => {
        selected = await pixels()
        // Find Nord red below the Location's centre, allowing for the antialiased edge.
        for (let i = selected.length / 2; i < selected.length; i += 4) {
          const [r, g, b] = selected.slice(i, i + 3) as [number, number, number]
          if (Math.abs(r - 191) <= 12 && Math.abs(g - 97) <= 12 && Math.abs(b - 106) <= 12) {
            return Math.floor(i / 20) - 30
          }
        }
        return -1
      })
      // At street zoom, the one-Crash Location needs room for its halo outside the hexagon.
      .toBeGreaterThanOrEqual(view === 'tilt=0' ? 13 : 1)
    await page.getByRole('button', { exact: true, name: map.details.close }).click()
    await expect(heading).toBeHidden()
    await expect
      .poll(async () => {
        const unselected = await pixels()
        const changed = (from: number, to: number) =>
          selected.slice(from, to).some((value, i) => Math.abs(value - unselected[from + i]!) > 8)
        const middle = selected.length / 2
        return [changed(0, middle), changed(middle, selected.length)]
      })
      .toEqual([view !== 'turn=25&tilt=50', true])
  }
})

test('changing the theme repaints the map and its lights', async ({ page }) => {
  await preserveMapPixels(page)
  await page.goto(`/?at=${place.at},16&flat=1`)
  await expect(loaded(page)).toBeVisible()
  /** How bright a Location's middle and the empty map beside it are. */
  const brightness = () =>
    page.evaluate(() => {
      const map = document.querySelector<HTMLCanvasElement>('.maplibregl-canvas')!
      const { right, top } = document.querySelector('.sheet, .panel')!.getBoundingClientRect()
      const phone = innerWidth < 500
      const x = phone ? innerWidth / 2 : (innerWidth + right) / 2
      const y = phone ? top / 2 : innerHeight / 2
      const scale = map.width / map.clientWidth
      const copy = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!
      const [light, empty] = [0, 90].map((aside) => {
        copy.drawImage(map, (x + aside) * scale, (y + aside) * scale, 1, 1, 0, 0, 1, 1)
        const [r, g, b] = copy.getImageData(0, 0, 1, 1).data
        return r! + g! + b!
      })
      return { empty: empty!, lit: light! - empty! }
    })
  const look = async () => {
    const { empty, lit } = await brightness()
    return `${lit > 0 ? 'lighter' : 'darker'} on ${empty > 380 ? 'pale' : 'dark'}`
  }
  await expect.poll(look).toBe('lighter on dark')
  await page.getByRole('button', { name: map.use_light }).click()
  await expect.poll(look).toBe('darker on pale')
  await page.getByRole('button', { name: map.use_dark }).click()
  await expect.poll(look).toBe('lighter on dark')
})

test('changing the theme while the map has lost its graphics memory adds no error', async ({
  page,
}) => {
  await page.goto(`/?at=${place.at},16&flat=1`)
  await expect(loaded(page)).toBeVisible()
  const added = await page.locator('body > *').count()
  await page.evaluate(() => {
    const lost = document
      .querySelector<HTMLCanvasElement>('.maplibregl-canvas')!
      .getContext('webgl2')!
      .getExtension('WEBGL_lose_context')!
    lost.loseContext()
    Object.assign(window, { restore: () => lost.restoreContext() })
  })
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: map.use_light }).press('Enter')
  await page.waitForTimeout(500)
  await page.evaluate(() => (window as unknown as { restore: () => void }).restore())
  await expect(page.getByRole('button', { name: map.use_dark })).toBeVisible()
  await expect(loaded(page)).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page.locator('body > *')).toHaveCount(added)
})

test('the message about finding you leaves the theme button clear', async ({ isMobile, page }) => {
  if (isMobile) await page.setViewportSize({ height: 720, width: 320 })
  await page.goto('/')
  await page.getByRole('button', { name: words.location.use }).click()
  const message = page.locator('.location-message')
  await expect(message).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: map.use_light }).click({ timeout: 2_000 })
  await expect(message).toBeVisible()
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
})

test('the dot where you are lies on the map as it tilts', async ({ context, page }) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 49.123451, longitude: -123.234561 })
  await page.goto('/')
  await expect(loaded(page)).toBeVisible()
  await page.getByRole('button', { name: words.location.use }).click()
  const dot = page.getByRole('img', { name: words.location.here })
  const squash = async () => {
    const { height, width } = (await dot.boundingBox())!
    return height / width
  }
  await expect.poll(squash).toBeLessThan(0.9)
  await page.getByRole('radio', { name: map.flat }).click()
  await expect.poll(squash).toBeCloseTo(1, 1)
})

/** WCAG contrast ratio for two sRGB colours. */
function contrast(first: number[], second: number[]) {
  const luminance = (rgb: number[]) => {
    const [r, g, b] = rgb.map((value) => {
      const channel = value / 255
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    }) as [number, number, number]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [a, b] = [luminance(first), luminance(second)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

test('the current location dot and compass use their Nord colours in both themes', async ({
  context,
  page,
}) => {
  const [latitude, longitude] = place.at.split(',').map(Number) as [number, number]
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude, longitude })
  await page.goto(`/?at=${place.at},16&turn=25`)
  const arrow = page.getByRole('button', { name: map.north }).locator('path').first()
  const dot = page.getByRole('img', { name: words.location.here })
  await page.getByRole('button', { name: words.location.use }).click()
  for (const [theme, locationColour] of [
    ['dark', 'rgb(208, 135, 112)'],
    ['light', 'rgb(191, 97, 106)'],
  ] as const) {
    await test.step(theme, async () => {
      if (theme === 'light') await page.getByRole('button', { name: map.use_light }).click()
      await expect(arrow).toHaveCSS('fill', 'rgb(191, 97, 106)')
      await expect(dot).toHaveCSS('background-color', locationColour)

      const { border, fill } = await dot.evaluate((element) => {
        const { backgroundColor, borderTopColor } = getComputedStyle(element)
        const channels = (rgb: string) => rgb.match(/\d+/g)!.map(Number)
        return { border: channels(borderTopColor), fill: channels(backgroundColor) }
      })
      const { ring, ringHalo } = CRASH_COLOURS[theme]
      for (const surface of ['land', 'sea'] as const) {
        const background = BACKGROUND[theme][surface]
          .slice(1)
          .match(/../g)!
          .map((channel) => Number.parseInt(channel, 16))
        // A light ring can be seen against its own halo, and a dot by its border.
        expect(
          Math.max(contrast(ring, background), ringHalo ? contrast(ring, ringHalo) : 0),
          `ring against ${surface}`,
        ).toBeGreaterThanOrEqual(3)
        expect(
          Math.max(contrast(fill, background), contrast(border, background)),
          `dot against ${surface}`,
        ).toBeGreaterThanOrEqual(3)
      }
    })
  }
})

test('surfaces and controls keep their fills and contrast in both themes', async ({
  isMobile,
  page,
}) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined })
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      value: (_success: PositionCallback, failure: PositionErrorCallback) =>
        failure({
          code: 1,
        } as GeolocationPositionError),
    })
  })

  for (const theme of ['dark', 'light'] as const) {
    await test.step(theme, async () => {
      await page.emulateMedia({ colorScheme: theme })
      await page.goto(`/?at=${place.at},16&turn=25&place=${place.at}&involved=pedestrian`)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(page.getByRole('heading', { name: place.name })).toBeVisible()
      const palette =
        theme === 'dark'
          ? {
              border: [123, 128, 138],
              chosen: [136, 192, 208],
              control: [18, 21, 28],
              hover: [30, 38, 46],
              surface: [5, 7, 10],
            }
          : {
              border: [91, 103, 123],
              chosen: [52, 91, 136],
              control: [248, 249, 251],
              hover: [228, 233, 240],
              surface: [236, 239, 244],
            }

      type Sample = {
        border?: boolean
        fill: 'chosen' | 'control' | 'surface'
        hover?: boolean
        selector: string
        track?: boolean
      }

      async function check(widgets: Sample[]) {
        for (const { border, fill, hover, selector, track } of widgets) {
          const widget = page.locator(selector).first()
          await expect(widget).toBeVisible()
          const read = () =>
            widget.evaluate((element, track) => {
              const canvas = document.createElement('canvas')
              canvas.width = canvas.height = 1
              const context = canvas.getContext('2d', { willReadFrequently: true })!
              const pixel = (css: string) => {
                context.clearRect(0, 0, 1, 1)
                context.fillStyle = css
                context.fillRect(0, 0, 1, 1)
                return Array.from(context.getImageData(0, 0, 1, 1).data)
              }
              const styles = getComputedStyle(element, track ? '::before' : null)
              const text = track
                ? getComputedStyle(element.querySelector('[data-slot="switch-thumb"]')!)
                    .backgroundColor
                : styles.color
              return {
                background: pixel(styles.backgroundColor),
                edge: pixel(styles.borderTopColor),
                text: pixel(text).slice(0, 3),
                width: styles.borderTopWidth,
              }
            }, !!track)
          const checkColour = async (background: number[]) => {
            const actual = await read()
            expect(actual.background, selector).toEqual([...background, 255])
            expect(
              contrast(actual.text, actual.background.slice(0, 3)),
              selector,
            ).toBeGreaterThanOrEqual(track ? 3 : 4.5)
            if (fill === 'chosen') expect(actual.text, selector).toEqual(palette.surface)
            if (border) {
              expect(actual.width, selector).toBe('1px')
              expect(actual.edge, selector).toEqual([...palette.border, 255])
              expect(
                contrast(actual.edge.slice(0, 3), palette.surface),
                selector,
              ).toBeGreaterThanOrEqual(4.6)
              expect(
                contrast(actual.edge.slice(0, 3), palette.control),
                selector,
              ).toBeGreaterThanOrEqual(4.6)
              if (fill !== 'chosen') {
                expect(
                  contrast(actual.edge.slice(0, 3), actual.background.slice(0, 3)),
                  selector,
                ).toBeGreaterThanOrEqual(3)
              }
            }
          }
          await checkColour(palette[fill])
          if (hover && !isMobile) {
            await widget.hover()
            await checkColour(fill === 'chosen' ? palette.chosen : palette.hover)
            await page.mouse.move(0, 0)
          }
        }
      }

      await check([
        { fill: 'surface', selector: isMobile ? '.sheet' : '.panel' },
        { fill: 'surface', selector: '.colour-key' },
        { border: true, fill: 'control', hover: true, selector: '.search' },
        { border: true, fill: 'control', hover: true, selector: '.share-button' },
        { border: true, fill: 'control', hover: true, selector: '.theme-control button' },
        {
          border: true,
          fill: 'control',
          hover: true,
          selector: '.map-controls > div:first-child button',
        },
        { border: true, fill: 'control', hover: true, selector: `[aria-label="${map.north}"]` },
        { border: true, fill: 'control', selector: `.map-controls [aria-label="${map.view}"]` },
        { fill: 'control', hover: true, selector: '.map-controls [data-unchecked]' },
        { fill: 'chosen', hover: true, selector: '.map-controls [data-checked]' },
      ])
      if (isMobile) {
        await check([{ border: true, fill: 'control', selector: '.filter-button' }])
        const filters = page.locator('.filter-button')
        if ((await filters.getAttribute('aria-expanded')) === 'false') await filters.click()
        await expect(filters).toHaveAttribute('aria-expanded', 'true')
        await check([{ fill: 'chosen', selector: '.filter-button strong' }])
      }

      await check([
        { border: true, fill: 'control', selector: '.graph-period' },
        { fill: 'control', hover: true, selector: '.graph-period [data-unchecked]' },
        { fill: 'chosen', hover: true, selector: '.graph-period [data-checked]' },
        { border: true, fill: 'control', hover: true, selector: '.street-view' },
        {
          border: true,
          fill: 'control',
          hover: true,
          selector: '.filter-chips button:not([data-pressed])',
        },
        { border: true, fill: 'chosen', hover: true, selector: '.filter-chips [data-pressed]' },
        {
          border: true,
          fill: 'control',
          hover: true,
          selector: '.filter-switch button',
          track: true,
        },
      ])
      // The track is solid, so make sure it doesn't cover the sides of the focus outline.
      const offSwitch = page.locator('.filter-switch button').first()
      await page.keyboard.press('Tab')
      await offSwitch.focus()
      const side = async () => {
        const picture = await offSwitch.screenshot({ scale: 'css' })
        return page.evaluate(async (bytes) => {
          const image = await createImageBitmap(new Blob([new Uint8Array(bytes)]))
          const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!
          context.drawImage(image, 0, 0)
          const y = Math.floor(image.height / 2)
          return [1, image.width - 2].map((x) =>
            Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3)),
          )
        }, Array.from(picture))
      }
      await expect.poll(side).toEqual([palette.chosen, palette.chosen])
      await offSwitch.click()
      await check([
        {
          border: true,
          fill: 'chosen',
          hover: true,
          selector: '.filter-switch [role="switch"][data-checked]',
          track: true,
        },
      ])
      await page.keyboard.press('Tab')
      const selectedPeriod = page.locator('.graph-period [data-checked]')
      await selectedPeriod.focus()
      await expect(selectedPeriod).toBeFocused()
      const focus = await selectedPeriod.evaluate((element) => {
        const style = getComputedStyle(element)
        return {
          color: style.outlineColor.match(/\d+/g)!.map(Number),
          offset: style.outlineOffset,
          width: style.outlineWidth,
        }
      })
      expect(focus).toMatchObject({ color: palette.surface, offset: '-2px', width: '2px' })
      expect(contrast(focus.color, palette.chosen)).toBeGreaterThanOrEqual(3)

      await page.locator('.share-button').click()
      await check([
        { border: true, fill: 'surface', selector: '.share-card' },
        {
          border: true,
          fill: 'control',
          hover: true,
          selector: '.share-actions button:not([data-main])',
        },
        { border: true, fill: 'chosen', hover: true, selector: '.share-actions button[data-main]' },
      ])
      await page.keyboard.press('Escape')
      await expect(page.locator('.share-card')).toBeHidden()

      await page.getByRole('combobox').fill('Kite Lane')
      await expect(page.getByRole('option', { name: place.name })).toBeVisible()
      await check([{ border: true, fill: 'surface', selector: '.search-results' }])
      await page.keyboard.press('Escape')

      await page.getByRole('button', { name: words.location.use }).click()
      await check([{ border: true, fill: 'surface', selector: '.location-message' }])
      await check([{ border: true, fill: 'surface', selector: '.map-notice .notice' }])
    })
  }
})
