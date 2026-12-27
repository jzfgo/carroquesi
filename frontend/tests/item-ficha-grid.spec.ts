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
const GUTTER = 16
const LEAD = 18
const FICHA_GAP = 10
const LABEL_X = GUTTER + LEAD + FICHA_GAP
const AMOUNT_END = 2 * GUTTER + 14
const GROUP_GAP = 24
const HIT_TAP = 48

const entry = (amount: number, store: string, day: string, line: number) => ({
  item_id: SEED_ITEMS[LIST_ID][line].id,
  amount,
  is_sin_precio: false,
  price_per: null,
  store,
  purchased_at: `2026-${day}T10:00:00`,
  quantity: null,
  reduced: false,
  price_before: null,
  pack: null,
  name: CAFE.name,
  brand: CAFE.brand,
  own: true,
})

async function boxOf(locator: Locator) {
  const b = await locator.first().boundingBox()
  expect(b).not.toBeNull()
  return b ?? { x: 0, y: 0, width: 0, height: 0 }
}

const right = (b: { x: number; width: number }) => b.x + b.width
const bottom = (b: { y: number; height: number }) => b.y + b.height

const PRICED = [
  entry(4.2, 'Mercadona', '07-01', 0),
  entry(4.5, 'Mercadona', '06-01', 1),
  entry(4.9, 'Carrefour', '04-01', 2),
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
      body: JSON.stringify({ entries, category: null, store_order: [] }),
    }),
  )
  await page.goto(`/lists/${LIST_ID}`)
  await page
    .locator('.item-card')
    .filter({ hasText: CAFE.name })
    .locator('.item-card__body')
    .click()
  const ficha = page.locator('.item-ficha-sheet')
  await expect(ficha.locator('.ficha__section').first()).toBeVisible()
  return ficha
}

test.use({ reducedMotion: 'reduce' })

for (const width of [360, 412]) {
  test(`the ficha sits on the grid at ${width}px`, async ({ page }) => {
    const ficha = await openFicha(page, width)
    await expect(ficha.locator('button.ficha__last')).toBeVisible()

    const amountEnd = width - AMOUNT_END
    expect((await boxOf(ficha.locator('.ficha__title'))).x).toBeCloseTo(
      GUTTER,
      0,
    )
    await expect(ficha.locator('.ficha__subtitle')).toHaveCount(0)
    const ink2 = await page.evaluate<string>(`(() => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--ink-2)'
      document.querySelector('.ficha').appendChild(probe)
      const color = getComputedStyle(probe).color
      probe.remove()
      return color
    })()`)
    const glyphs = ficha.locator('.ficha__field-glyph')
    const glyphCount = await glyphs.count()
    expect(glyphCount).toBeGreaterThan(0)
    for (let i = 0; i < glyphCount; i++) {
      const box = await boxOf(glyphs.nth(i))
      expect(box.x).toBeCloseTo(GUTTER, 0)
      expect(box.width).toBeCloseTo(LEAD, 0)
      await expect(glyphs.nth(i)).toHaveCSS('color', ink2)
    }
    const labels = ficha.locator('.ficha__field-label')
    const labelCount = await labels.count()
    expect(labelCount).toBe(glyphCount)
    for (let i = 0; i < labelCount; i++) {
      expect((await boxOf(labels.nth(i))).x).toBeCloseTo(LABEL_X, 0)
    }
    expect(
      right(await boxOf(ficha.locator('.ficha__field-value'))),
    ).toBeCloseTo(amountEnd, 0)
    expect(
      right(await boxOf(ficha.locator('.ficha__last-chevron'))),
    ).toBeCloseTo(width - GUTTER, 0)
    expect(
      right(await boxOf(ficha.locator('.ficha__field-chevron'))),
    ).toBeCloseTo(width - GUTTER, 0)
    const scan = await boxOf(ficha.locator('.ficha__icon-btn'))
    expect(scan.x + scan.width / 2).toBeCloseTo(width - GUTTER - 7, 0)
    const code = ficha.locator('.ficha__field-wrap:has(.ficha__icon-btn)')
    expect(right(await boxOf(code.locator('.ficha__field-value')))).toBeCloseTo(
      amountEnd,
      0,
    )
    await expect(code.locator('.ficha__field-chevron')).toHaveCount(0)

    const title = await boxOf(ficha.locator('.ficha__title'))
    const lastEyebrow = await boxOf(
      ficha.locator('.ficha__last .ficha__eyebrow'),
    )
    expect(lastEyebrow.y - bottom(title)).toBeCloseTo(GROUP_GAP, 0)

    const sections = ficha.locator('.ficha__section')
    const price = await boxOf(ficha.locator('.ficha__last'))
    const product = await boxOf(
      sections.nth(0).locator('.ficha__section-eyebrow'),
    )
    expect(product.y - bottom(price)).toBeCloseTo(GROUP_GAP, 0)
    const productSection = await boxOf(sections.nth(0))
    const trail = await boxOf(
      sections.nth(1).locator('.ficha__section-eyebrow'),
    )
    expect(trail.y - bottom(productSection)).toBeCloseTo(GROUP_GAP, 0)
  })

  test(`a ficha with no last price keeps the group gap at ${width}px`, async ({
    page,
  }) => {
    const ficha = await openFicha(page, width, [])
    await expect(ficha.locator('.ficha__last')).toHaveCount(0)
    const title = await boxOf(ficha.locator('.ficha__title'))
    const product = await boxOf(ficha.locator('.ficha__section-eyebrow'))
    expect(product.y - bottom(title)).toBeCloseTo(GROUP_GAP, 0)
  })

  test(`the history sits on the grid at ${width}px`, async ({ page }) => {
    const ficha = await openFicha(page, width)
    await ficha.locator('button.ficha__last').click()
    await ficha.locator('.phv__row').first().click()

    const edge = width - GUTTER
    const chart = await boxOf(ficha.locator('.phv__chart'))
    expect(chart.x).toBeCloseTo(0, 0)
    expect(chart.width).toBeCloseTo(width, 0)
    expect((await boxOf(ficha.locator('.ficha__title'))).x).toBeCloseTo(
      GUTTER,
      0,
    )
    const dot = await boxOf(ficha.locator('.phv__lead'))
    expect(dot.x).toBeCloseTo(GUTTER, 0)
    expect(dot.width).toBeCloseTo(10, 0)
    for (const text of ['.phv__name', '.phv__record-date']) {
      expect((await boxOf(ficha.locator(text))).x).toBeCloseTo(42, 0)
    }
    for (const atEdge of ['.phv__price', '.phv__record-chevron']) {
      expect(right(await boxOf(ficha.locator(atEdge)))).toBeCloseTo(edge, 0)
    }
    expect(
      right(await boxOf(ficha.locator('.phv__record-figure'))),
    ).toBeCloseTo(width - AMOUNT_END, 0)
    for (const radio of await ficha.getByRole('radio').all()) {
      expect((await boxOf(radio)).height).toBeGreaterThanOrEqual(44)
    }
    await expect(ficha.locator('.phv__draw')).toHaveCSS(
      'animation-name',
      'none',
    )
    await expect(ficha.locator('.pills__pill').first()).toHaveCSS(
      'transition-property',
      'none',
    )
  })

  test(`the ficha's steps sit on the grid at ${width}px`, async ({ page }) => {
    const ficha = await openFicha(page, width)
    const edge = width - GUTTER

    await ficha.getByRole('button', { name: /nombre/i }).click()
    const renameInput = await boxOf(ficha.locator('.ficha__input'))
    const renameDone = await boxOf(ficha.locator('.ficha__done-btn'))
    expect(renameInput.x).toBeCloseTo(GUTTER, 0)
    expect(right(renameInput)).toBeCloseTo(edge, 0)
    expect(renameDone.x).toBeCloseTo(GUTTER, 0)
    expect(right(renameDone)).toBeCloseTo(edge, 0)
    expect(renameDone.height).toBeCloseTo(HIT_TAP, 0)
    expect(renameDone.y).toBeGreaterThan(bottom(renameInput))
    await expect(ficha.getByRole('button', { name: 'Cancelar' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await ficha.getByRole('button', { name: /^código/i }).click()
    const codeInput = await boxOf(ficha.locator('.ficha__input'))
    const codeDone = await boxOf(ficha.locator('.ficha__done-btn'))
    expect(codeInput.x).toBeCloseTo(GUTTER, 0)
    expect(right(codeInput)).toBeCloseTo(edge, 0)
    expect(codeDone.x).toBeCloseTo(GUTTER, 0)
    expect(right(codeDone)).toBeCloseTo(edge, 0)
    expect(codeDone.height).toBeCloseTo(HIT_TAP, 0)
    expect(codeDone.y).toBeGreaterThan(bottom(codeInput))
    await expect(ficha.getByRole('button', { name: 'Cancelar' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await ficha.getByRole('button', { name: /formato/i }).click()
    const formatDone = await boxOf(ficha.locator('.ficha__done-btn'))
    expect(formatDone.x).toBeCloseTo(GUTTER, 0)
    expect(right(formatDone)).toBeCloseTo(edge, 0)
    expect(formatDone.height).toBeCloseTo(HIT_TAP, 0)
    await expect(ficha.getByRole('button', { name: 'Cancelar' })).toHaveCount(0)
  })
}
