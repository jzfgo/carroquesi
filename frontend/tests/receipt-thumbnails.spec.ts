import type { Page } from '@playwright/test'
import type { PurchaseHeader } from '../src/types'
import {
  expect,
  expectScreenshot,
  hidePrimingCard,
  linesOn,
  SEED_ITEMS,
  SEED_LISTS,
  SEED_TRIPS,
  serveReceiptConsent,
  serveTrips,
  test,
} from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const [TRIP_WITH_FILE, TRIP_WITHOUT] = SEED_TRIPS
const RECORDS = SEED_ITEMS[LIST_ID].filter((i) => i.purchased)

function installTrips(page: Page, trips: PurchaseHeader[]) {
  const lines = trips.flatMap((trip) => linesOn(trip, RECORDS))
  serveTrips(page, LIST_ID, trips, lines)
}

function tripCard(page: Page, store: string) {
  return page.locator('.trip-card').filter({ hasText: store })
}

const FIXED_NOW = new Date('2026-07-15T10:00:00Z')

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW)
  await hidePrimingCard(page)
  installTrips(page, SEED_TRIPS)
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
      await expect(img).toHaveAttribute('src', /^blob:/)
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
      await expect(withFile).toHaveCSS('margin-bottom', '32px')
      const relief = await withFile.evaluate((el) => {
        const cs = el.ownerDocument.defaultView!.getComputedStyle(el)
        return [cs.boxShadow, cs.borderTopColor, cs.borderBottomColor]
      })
      const pending = page.locator('.paper--pending').first()
      await expect(pending).toHaveCSS('box-shadow', relief[0])
      await expect(pending).toHaveCSS('border-top-color', relief[1])
      await expect(pending).toHaveCSS('border-bottom-color', relief[2])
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

const miniature = (page: Page) =>
  tripCard(page, TRIP_WITH_FILE.store ?? '').locator('.trip-thumb__img')

const expectDrawn = async (page: Page) => {
  await expect(miniature(page)).toBeVisible()
  await expect(miniature(page)).not.toHaveJSProperty('naturalWidth', 0)
}

test('a miniature seen once shows again with no request', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => {
    if (/thumb-url|__gcs__/.test(request.url())) asked.push(request.url())
  })
  await expect(async () => {
    asked.length = 0
    await page.reload()
    await expectDrawn(page)
    expect(asked).toEqual([])
  }).toPass()
})

test('a miniature whose bytes cannot be read shows from its URL', async ({
  page,
}) => {
  await page.route(/__gcs__/, (route) =>
    route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': 'https://other.example' },
      path: 'tests/receipt-file.png',
    }),
  )
  const neverSeen = {
    ...TRIP_WITH_FILE,
    receipt: { ...TRIP_WITH_FILE.receipt!, scan_id: 'scan-no-cors' },
  }
  installTrips(page, [neverSeen, TRIP_WITHOUT])
  await page.reload()

  await expect(miniature(page)).toHaveAttribute('src', /__gcs__/)
  await expectDrawn(page)
})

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

test('a ticket sits on the grid, folded or open', async ({ page }) => {
  const card = tripCard(page, TRIP_WITH_FILE.store ?? '')
  const toggle = card.locator('.trip-card__toggle')

  const box = async (selector: string) => {
    const b = await card.locator(selector).first().boundingBox()
    expect(b).not.toBeNull()
    return b ?? { x: 0, y: 0, width: 0, height: 0 }
  }
  const midX = (b: { x: number; width: number }) => b.x + b.width / 2
  const midY = (b: { y: number; height: number }) => b.y + b.height / 2
  const header = ['.trip-thumb', '.trip-card__titles', '.trip-card__total']

  if ((await toggle.getAttribute('aria-expanded')) === 'true') {
    await toggle.click()
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  const folded = await Promise.all(header.map(box))
  const fold = await box('.trip-card__chevron')

  await toggle.click()
  await expect(card.locator('.item-card').first()).toBeVisible()
  const open = await Promise.all(header.map(box))
  expect(open).toEqual(folded)

  const [thumb, titles, total] = open
  const pencil = await box('.trip-card__correct svg')
  const lead = await box('.item-card__rebuy')
  const name = await box('.item-card__name')
  const chevron = await box('.item-card__chevron')

  expect(midX(lead)).toBe(midX(thumb))
  expect(midX(await box('.item-card__rebuy svg'))).toBe(midX(thumb))
  expect(titles.x - (thumb.x + thumb.width)).toBe(thumb.x)
  expect(name.x).toBe(titles.x)
  expect(midX(chevron)).toBe(midX(pencil))
  const amount = await box('.item-card__amount-total')
  expect(amount.x + amount.width).toBe(total.x + total.width)
  const width = page.viewportSize()?.width ?? 0
  expect(width - (total.x + total.width)).toBeCloseTo(
    2 * (width - midX(pencil)),
    0,
  )
  expect(midX(fold)).toBe(midX(pencil))
  expect(Math.abs(midY(titles) - midY(thumb))).toBeLessThanOrEqual(0.5)
  expect(Math.abs(midY(pencil) - midY(total))).toBeLessThanOrEqual(0.5)

  const pending = page.locator('.item-card--pending').first()
  const circle = await pending.locator('.item-card__circle').boundingBox()
  if (!circle) throw new Error('missing pending circle')
  const pendingName = await pending.locator('.item-card__name').boundingBox()
  expect(midX(circle)).toBe(midX(lead))
  expect(pendingName?.x).toBe(name.x)

  const rebuyMetrics = await card
    .locator('.item-card__rebuy svg')
    .first()
    .evaluate((el) => {
      const view = el.ownerDocument.defaultView
      if (!view) throw new Error('missing defaultView')
      const svgRect = el.getBoundingClientRect()
      const viewBoxWidth = Number(
        (el.getAttribute('viewBox') ?? '').trim().split(/\s+/)[2],
      )
      const scale = svgRect.width / viewBoxWidth
      const renderedStroke =
        parseFloat(view.getComputedStyle(el).strokeWidth) * scale
      const paths = el.querySelectorAll('path')
      let arcWidth = 0
      for (let i = 0; i < paths.length; i++) {
        arcWidth = Math.max(arcWidth, paths[i].getBBox().width)
      }
      return {
        width: svgRect.width,
        height: svgRect.height,
        renderedStroke,
        outerDiameter: arcWidth * scale + renderedStroke,
      }
    })
  expect(rebuyMetrics.width).toBe(22)
  expect(rebuyMetrics.height).toBe(22)
  expect(Math.abs(rebuyMetrics.outerDiameter - 22)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(rebuyMetrics.renderedStroke - 1.75)).toBeLessThanOrEqual(0.1)

  const count = await page.locator('.paper__title-count').first().boundingBox()
  expect(count && midX(count)).toBe(midX(pencil))
})

test('an open trip folds without moving its header', async ({ page }) => {
  const openTrip = {
    ...TRIP_WITHOUT,
    id: 'trip-sin-cerrar',
    store: 'Sin cerrar',
    opened_at: '2026-07-14T09:00:00Z',
    tears_off_at: '2026-07-15T00:00:00Z',
    closed_at: null,
    total: null,
  }
  installTrips(page, [openTrip, ...SEED_TRIPS])
  await page.reload()

  const card = page.locator('.trip-card--proto')
  const toggle = card.locator('.trip-card__toggle')
  const boxes = () =>
    Promise.all(
      ['.trip-card__header', '.trip-card__titles'].map((s) =>
        card.locator(s).boundingBox(),
      ),
    )

  if ((await toggle.getAttribute('aria-expanded')) === 'true') {
    await toggle.click()
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  const folded = await boxes()

  await toggle.click()
  await expect(card.locator('.trip-card__seal')).toBeVisible()
  expect(await boxes()).toEqual(folded)
})

test('a ticket folds its lines over time, at once with reduced motion', async ({
  page,
}) => {
  const card = tripCard(page, TRIP_WITH_FILE.store ?? '')
  const toggle = card.locator('.trip-card__toggle')
  const fold = card.locator('.trip-card__fold')

  if ((await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click()
  }
  await expect(card).not.toHaveClass(/trip-card--opening/)
  await expect(fold).toHaveCSS('transition-property', 'grid-template-rows')
  await expect(fold).toHaveCSS('transition-duration', '0.32s')

  const folding = await toggle.evaluate(async (el) => {
    el.click()
    await new Promise((r) => setTimeout(r))
    const c = el.closest('.trip-card')
    return {
      closing: c?.classList.contains('trip-card--closing'),
      mounted: c?.querySelector('.trip-card__fold') != null,
    }
  })
  expect(folding).toEqual({ closing: true, mounted: true })
  await expect(fold).toHaveCount(0)
  await expect(card).not.toHaveClass(/trip-card--closing/)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await toggle.click()
  await expect(fold).toHaveCSS('transition-duration', '0s')
  await toggle.click()
  await expect(fold).toHaveCount(0)
})
