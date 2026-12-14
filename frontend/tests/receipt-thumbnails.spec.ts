import type { Page } from '@playwright/test'
import {
  expect,
  expectScreenshot,
  hidePrimingCard,
  SEED_ITEMS,
  SEED_LISTS,
  SEED_TRIPS,
  serveReceiptConsent,
  test,
} from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const TRIP_WITH_FILE = SEED_TRIPS.purchases[0]
const TRIP_WITHOUT = SEED_TRIPS.purchases[1]

async function installTrips(page: Page) {
  const records = SEED_ITEMS[LIST_ID].filter((i) => i.purchased)
  await page.route(/\/purchases(\?|$)/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(SEED_TRIPS),
    }),
  )
  await page.route(/\/purchases\/[^/]+\/items(\?|$)/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(records),
    }),
  )
}

function tripCard(page: Page, store: string) {
  return page.locator('.trip-card').filter({ hasText: store })
}

const FIXED_NOW = new Date('2026-07-15T10:00:00Z')

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW)
  await hidePrimingCard(page)
  await installTrips(page)
  await page.goto(`/lists/${LIST_ID}`)
  await expect(tripCard(page, TRIP_WITHOUT.store ?? '')).toBeVisible()
})

const THEMES = [
  { name: 'light', colorScheme: 'light' as const },
  { name: 'dark', colorScheme: 'dark' as const },
]

for (const { name: themeName, colorScheme } of THEMES) {
  test.describe(`${themeName} mode`, () => {
    test.use({ colorScheme })

    test('the two 25b states: solid miniature and dashed camera', async ({
      page,
    }) => {
      const withFile = tripCard(page, TRIP_WITH_FILE.store ?? '')
      const without = tripCard(page, TRIP_WITHOUT.store ?? '')

      const img = withFile.locator('.trip-thumb__img')
      await expect(img).toBeVisible()
      await expect(img).toHaveAttribute('src', /__gcs__/)
      await expect(withFile.getByText('Ticket guardado')).toBeVisible()

      await expect(without.locator('.trip-thumb--empty')).toBeVisible()
      await expect(without.getByText('Sin ticket · escanéalo')).toBeVisible()

      await expect(withFile.locator('.trip-thumb')).toHaveCSS(
        'border-top-style',
        'solid',
      )
      await expect(without.locator('.trip-thumb')).toHaveCSS(
        'border-top-style',
        'dashed',
      )

      await expect(withFile).toHaveCSS('border-top-left-radius', '0px')
      await expect(withFile).toHaveCSS('margin-bottom', '12px')
      const ticket = await withFile.boundingBox()
      const root = await page.locator('#root').boundingBox()
      expect(ticket).not.toBeNull()
      expect(root).not.toBeNull()
      expect(ticket?.x).toBe(root?.x)
      expect(ticket?.width).toBe(root?.width)

      await expectScreenshot(page, `receipt-thumbnails-${themeName}.png`)
    })

    test('the solid thumb opens the paper fullscreen', async ({ page }) => {
      await tripCard(page, TRIP_WITH_FILE.store ?? '')
        .getByRole('button', { name: 'Ver el ticket' })
        .click()

      const viewer = page.getByRole('dialog', { name: 'Ticket' })
      await expect(viewer).toBeVisible()
      await expect(viewer.locator('.rfv__img')).toHaveAttribute(
        'src',
        /__gcs__/,
      )
      await expectScreenshot(page, `receipt-viewer-${themeName}.png`)

      await page.keyboard.press('Escape')
      await expect(viewer).toBeHidden()
    })
  })
}

test('a consent-declined member sees stored paper but no dashed hole', async ({
  page,
}) => {
  await serveReceiptConsent(page, 'declined')
  await page.goto(`/lists/${LIST_ID}`)

  const withFile = tripCard(page, TRIP_WITH_FILE.store ?? '')
  const without = tripCard(page, TRIP_WITHOUT.store ?? '')
  await expect(withFile.locator('.trip-thumb--solid')).toBeVisible()
  await expect(withFile.getByText('Ticket guardado')).toBeVisible()
  await expect(without).toBeVisible()
  await expect(without.locator('.trip-thumb')).toHaveCount(0)
  await expect(without.getByText('Sin ticket · escanéalo')).toHaveCount(0)

  await withFile.getByRole('button', { name: 'Ver el ticket' }).click()
  await expect(page.getByRole('dialog', { name: 'Ticket' })).toBeVisible()
})

test('the dashed thumb launches the scan flow', async ({ page }) => {
  await tripCard(page, TRIP_WITHOUT.store ?? '')
    .getByRole('button', { name: 'Escanear el ticket' })
    .click()
  await expect(page.getByRole('button', { name: 'Tomar foto' })).toBeVisible()
})

test('an open ticket sits on the grid: one text column, centred header', async ({
  page,
}) => {
  const card = tripCard(page, TRIP_WITH_FILE.store ?? '')
  const toggle = card.locator('.trip-card__toggle')
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click()
  }
  await expect(card.locator('.item-card').first()).toBeVisible()

  const box = async (selector: string) => {
    const b = await card.locator(selector).first().boundingBox()
    expect(b).not.toBeNull()
    return b ?? { x: 0, y: 0, width: 0, height: 0 }
  }
  const middle = (b: { y: number; height: number }) => b.y + b.height / 2

  const thumb = await box('.trip-thumb')
  const titles = await box('.trip-card__titles')
  const total = await box('.trip-card__total')
  const pencil = await box('.trip-card__correct svg')
  const lead = await box('.item-card__rebuy')
  const name = await box('.item-card__name')

  expect(lead.x).toBe(thumb.x)
  expect(name.x).toBe(titles.x)
  expect(Math.abs(middle(titles) - middle(thumb))).toBeLessThanOrEqual(0.5)
  expect(Math.abs(middle(pencil) - middle(total))).toBeLessThanOrEqual(0.5)
})
