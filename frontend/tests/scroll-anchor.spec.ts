import type { Page } from '@playwright/test'
import type { ListItem, PurchaseHeader } from '../src/types'
import {
  expect,
  hidePrimingCard,
  linesOn,
  SEED_ITEMS,
  SEED_LISTS,
  serveTrips,
  test,
} from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const FIXED_NOW = new Date('2026-07-15T10:00:00Z')
const BASE_LINE = SEED_ITEMS[LIST_ID][2]
const OPEN_TRIP_ID = 'trip-open-today'
const CLOSED_AT = '2026-07-15T10:05:00Z'
const ANCHOR_STORE = 'Tienda 6'

function buildLine(id: string, name: string): ListItem {
  return {
    ...BASE_LINE,
    id,
    name,
    brand: null,
    stores: [],
    purchased: true,
    purchased_at: '2026-07-10T09:00:00Z',
    price: 2.5,
    price_per: null,
    price_store: null,
    purchase_id: null,
    purchase_ends_at: null,
  }
}

function buildTrips(closed: boolean): {
  purchases: PurchaseHeader[]
  lines: ListItem[]
} {
  const openTrip: PurchaseHeader = {
    id: OPEN_TRIP_ID,
    list_id: LIST_ID,
    opened_at: '2026-07-15T09:00:00Z',
    tears_off_at: '2026-07-16T00:00:00Z',
    closed_at: closed ? CLOSED_AT : null,
    store: closed ? 'Lidl' : null,
    total: closed ? 12.5 : null,
    has_receipt: false,
    receipt: null,
  }
  const openLines = linesOn(openTrip, [
    buildLine('open-1', 'Pan integral'),
    buildLine('open-2', 'Yogur natural'),
  ]).map((line) => ({
    ...line,
    purchased_at: '2026-07-15T09:15:00Z',
  }))

  const closedPurchases: PurchaseHeader[] = []
  const closedLines: ListItem[] = []
  for (let i = 1; i <= 9; i++) {
    const day = String(14 - i).padStart(2, '0')
    const trip: PurchaseHeader = {
      id: `trip-closed-${i}`,
      list_id: LIST_ID,
      opened_at: `2026-07-${day}T09:00:00Z`,
      tears_off_at: `2026-07-${day}T23:59:59Z`,
      closed_at: `2026-07-${day}T23:59:59Z`,
      store: `Tienda ${i}`,
      total: 10 + i,
      has_receipt: false,
      receipt: null,
    }
    closedPurchases.push(trip)
    closedLines.push(
      ...linesOn(trip, [
        buildLine(`c-${i}-1`, `Producto ${i} A`),
        buildLine(`c-${i}-2`, `Producto ${i} B`),
        buildLine(`c-${i}-3`, `Producto ${i} C`),
      ]),
    )
  }

  return {
    purchases: [openTrip, ...closedPurchases],
    lines: [...openLines, ...closedLines],
  }
}

async function openSeededList(page: Page, disableNativeAnchor: boolean) {
  const initial = buildTrips(false)
  serveTrips(page, LIST_ID, initial.purchases, initial.lines)
  await page.goto(`/lists/${LIST_ID}`)
  if (disableNativeAnchor) {
    await page.addStyleTag({
      content: 'html, body { overflow-anchor: none !important; }',
    })
  }
  await expect(page.locator('.trip-card')).toHaveCount(9)
  await expect(page.locator('.talon')).toBeVisible()
}

async function scrollToAnchorTrip(page: Page) {
  const header = page
    .locator('.trip-card')
    .filter({ hasText: ANCHOR_STORE })
    .locator('.trip-card__header')
  await expect(header).toBeVisible()
  const top = await header.evaluate((el) => el.getBoundingClientRect().top)
  await page.evaluate(
    `window.scrollTo(0, Math.max(0, window.scrollY + ${top} - 120))`,
  )
  await expect
    .poll(() => page.evaluate<number>('window.scrollY'))
    .toBeGreaterThan(400)
  return header
}

async function closeOpenTripRemotely(page: Page) {
  const updated = buildTrips(true)
  serveTrips(page, LIST_ID, updated.purchases, updated.lines)
  await page.evaluate(`document.dispatchEvent(new Event('visibilitychange'))`)
  await expect(page.locator('.trip-card')).toHaveCount(10)
  await expect(page.locator('.trip-card').first()).toContainText('Lidl')
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW)
  await hidePrimingCard(page)
})

test('keeps position when native overflow-anchor is disabled and another member closes the open trip', async ({
  page,
}) => {
  await openSeededList(page, true)
  const header = await scrollToAnchorTrip(page)
  const beforeTop = await header.evaluate(
    (el) => el.getBoundingClientRect().top,
  )

  await closeOpenTripRemotely(page)

  const afterTop = await header.evaluate((el) => el.getBoundingClientRect().top)
  expect(Math.abs(afterTop - beforeTop)).toBeLessThan(1.5)
})

test('does not double-compensate when native overflow-anchor is active', async ({
  page,
}) => {
  await openSeededList(page, false)
  const header = await scrollToAnchorTrip(page)
  const beforeTop = await header.evaluate(
    (el) => el.getBoundingClientRect().top,
  )

  await closeOpenTripRemotely(page)

  const afterTop = await header.evaluate((el) => el.getBoundingClientRect().top)
  expect(Math.abs(afterTop - beforeTop)).toBeLessThan(1.5)
})

test('keeps position when a ficha is open and overflow-anchor is disabled', async ({
  page,
}) => {
  await openSeededList(page, true)
  const header = await scrollToAnchorTrip(page)
  const anchorCard = page
    .locator('.trip-card')
    .filter({ hasText: ANCHOR_STORE })
  await anchorCard.locator('.item-card__body').first().click()
  const ficha = page.getByRole('dialog', { name: 'Producto 6 A' })
  await expect(ficha).toBeVisible()
  const beforeTop = await header.evaluate(
    (el) => el.getBoundingClientRect().top,
  )

  await closeOpenTripRemotely(page)
  await page.keyboard.press('Escape')
  await expect(ficha).toBeHidden()

  const afterTop = await header.evaluate((el) => el.getBoundingClientRect().top)
  expect(Math.abs(afterTop - beforeTop)).toBeLessThan(1.5)
})

test('stays at the top when scrollY is 0 and overflow-anchor is disabled', async ({
  page,
}) => {
  await openSeededList(page, true)
  expect(await page.evaluate<number>('window.scrollY')).toBe(0)

  await closeOpenTripRemotely(page)

  expect(await page.evaluate<number>('window.scrollY')).toBe(0)
})
