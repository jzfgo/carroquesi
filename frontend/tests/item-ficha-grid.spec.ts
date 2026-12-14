import type { Locator, Page } from '@playwright/test'
import {
  expect,
  hidePrimingCard,
  SEED_ITEMS,
  SEED_LISTS,
  test,
} from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const CAFE = SEED_ITEMS[LIST_ID][1]
const GUTTER = 20
const AMOUNT_END = GUTTER + 14 + 10
const GROUP_GAP = 24
const HIT_MIN = 44
const HIT_TAP = 48

const entry = (amount: number, store: string, day: string) => ({
  amount,
  is_sin_precio: false,
  price_per: null,
  store,
  purchased_at: `2026-${day}T10:00:00`,
  quantity: null,
  reduced: false,
  price_before: null,
})

async function boxOf(locator: Locator) {
  const b = await locator.first().boundingBox()
  expect(b).not.toBeNull()
  return b ?? { x: 0, y: 0, width: 0, height: 0 }
}

const right = (b: { x: number; width: number }) => b.x + b.width
const bottom = (b: { y: number; height: number }) => b.y + b.height

const PRICED = [
  entry(4.2, 'Mercadona', '07-01'),
  entry(4.5, 'Mercadona', '06-01'),
  entry(4.9, 'Carrefour', '04-01'),
]

async function openFicha(
  page: Page,
  width: number,
  entries: unknown[] = PRICED,
) {
  await hidePrimingCard(page)
  await page.setViewportSize({ width, height: 1400 })
  await page.route(new RegExp(`/items/${CAFE.id}/prices`), (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ entries }),
    }),
  )
  await page.goto(`/lists/${LIST_ID}`)
  await page
    .locator('.item-card')
    .filter({ hasText: CAFE.name })
    .locator('.item-card__body')
    .click()
  const ficha = page.locator('.item-ficha-sheet')
  await expect(ficha.locator('.phb__store-row').first()).toBeVisible()
  return ficha
}

test.use({ reducedMotion: 'reduce' })

for (const width of [360, 412]) {
  test(`the ficha sits on the grid at ${width}px`, async ({ page }) => {
    const ficha = await openFicha(page, width)
    await ficha.locator('.phb__store-row').first().click()
    await expect(ficha.locator('.phb__record').first()).toBeVisible()

    const amountEnd = width - AMOUNT_END
    expect((await boxOf(ficha.locator('.ficha__title'))).x).toBeCloseTo(
      GUTTER,
      0,
    )
    expect((await boxOf(ficha.locator('.ficha__field-label'))).x).toBeCloseTo(
      GUTTER,
      0,
    )
    expect(right(await boxOf(ficha.locator('.phb__store-price')))).toBeCloseTo(
      amountEnd,
      0,
    )
    expect(
      right(await boxOf(ficha.locator('.phb__record-figure'))),
    ).toBeCloseTo(amountEnd, 0)
    expect(
      right(await boxOf(ficha.locator('.ficha__field-value'))),
    ).toBeCloseTo(amountEnd, 0)
    expect(right(await boxOf(ficha.locator('.phb__chevron')))).toBeCloseTo(
      width - GUTTER,
      0,
    )
    expect(
      right(await boxOf(ficha.locator('.ficha__field-chevron'))),
    ).toBeCloseTo(width - GUTTER, 0)

    const subtitle = await boxOf(ficha.locator('.ficha__subtitle'))
    const lastEyebrow = await boxOf(
      ficha.locator('.ficha__last .ficha__eyebrow'),
    )
    expect(lastEyebrow.y - bottom(subtitle)).toBeCloseTo(GROUP_GAP, 0)

    const sections = ficha.locator('.ficha__section')
    const history = await boxOf(ficha.locator('.phb'))
    const product = await boxOf(
      sections.nth(0).locator('.ficha__section-eyebrow'),
    )
    expect(product.y - bottom(history)).toBeCloseTo(GROUP_GAP, 0)
    const productSection = await boxOf(sections.nth(0))
    const trail = await boxOf(
      sections.nth(1).locator('.ficha__section-eyebrow'),
    )
    expect(trail.y - bottom(productSection)).toBeCloseTo(GROUP_GAP, 0)
  })

  test(`a ficha with no last price keeps the group gap at ${width}px`, async ({
    page,
  }) => {
    const ficha = await openFicha(page, width, [
      { ...entry(0, 'Mercadona', '07-01'), amount: null, is_sin_precio: true },
    ])
    await expect(ficha.locator('.ficha__last')).toHaveCount(0)
    const subtitle = await boxOf(ficha.locator('.ficha__subtitle'))
    const firstRow = await boxOf(ficha.locator('.phb__store-row'))
    expect(firstRow.y - bottom(subtitle)).toBeCloseTo(GROUP_GAP, 0)
  })

  test(`the ficha's steps sit on the grid at ${width}px`, async ({ page }) => {
    const ficha = await openFicha(page, width)
    const edge = width - GUTTER

    await ficha.getByRole('button', { name: /nombre/i }).click()
    expect((await boxOf(ficha.locator('.ficha__input'))).x).toBeCloseTo(
      GUTTER,
      0,
    )
    expect(right(await boxOf(ficha.locator('.ficha__save-btn')))).toBeCloseTo(
      edge,
      0,
    )
    expect(
      (await boxOf(ficha.locator('.ficha__cancel-link'))).height,
    ).toBeGreaterThanOrEqual(HIT_MIN)
    await ficha.locator('.ficha__cancel-link').click()

    await ficha.getByRole('button', { name: 'Eliminar producto' }).click()
    for (const selector of ['.ficha__confirm-btn', '.ficha__cancel-btn']) {
      const b = await boxOf(ficha.locator(selector))
      expect(b.x).toBeCloseTo(GUTTER, 0)
      expect(right(b)).toBeCloseTo(edge, 0)
      expect(b.height).toBeCloseTo(HIT_TAP, 0)
    }
    await ficha.locator('.ficha__cancel-btn').click()

    await ficha.getByRole('button', { name: /formato/i }).click()
    for (const selector of ['.ficha__done-btn', '.ficha__cancel-btn']) {
      const b = await boxOf(ficha.locator(selector))
      expect(b.x).toBeCloseTo(GUTTER, 0)
      expect(right(b)).toBeCloseTo(edge, 0)
      expect(b.height).toBeCloseTo(HIT_TAP, 0)
    }
  })
}
