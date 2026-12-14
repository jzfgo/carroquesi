import type { Locator, Page } from '@playwright/test'
import {
  expect,
  hidePrimingCard,
  SEED_ITEMS,
  SEED_LISTS,
  test,
} from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const CART = SEED_ITEMS[LIST_ID].filter((i) => !i.purchased).slice(0, 2)
const GUTTER = 20
const AMOUNT_END = GUTTER + 16 + 8
const FIELD_TEXT = GUTTER + 1.5 + 12
const GROUP_GAP = 24
const BUTTON_GAP = 8
const HIT_MIN = 44
const PILL = 32

async function boxOf(locator: Locator) {
  const b = await locator.first().boundingBox()
  expect(b).not.toBeNull()
  return b ?? { x: 0, y: 0, width: 0, height: 0 }
}

const nearPixel = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1)

const right = (b: { x: number; width: number }) => b.x + b.width
const bottom = (b: { y: number; height: number }) => b.y + b.height

async function openClose(page: Page, width: number) {
  await hidePrimingCard(page)
  await page.setViewportSize({ width, height: 1400 })
  await page.goto(`/lists/${LIST_ID}`)
  for (const item of CART) {
    await page
      .locator('.item-card')
      .filter({ hasText: item.name })
      .getByRole('checkbox', { name: 'Marcar como comprado' })
      .click()
  }
  await page.locator('.talon__seal').click()
  const sheet = page.locator('.close-sheet')
  await expect(sheet.locator('.psheet-row')).toHaveCount(CART.length)
  return sheet
}

async function tapsOutside(target: Locator, by: number) {
  const b = await boxOf(target)
  return target.evaluate(
    (el, [x, above, below]) =>
      [above, below].map((y) =>
        el.contains(el.ownerDocument.elementFromPoint(x, y)),
      ),
    [b.x + b.width / 2, b.y - by, bottom(b) + by],
  )
}

test.use({ reducedMotion: 'reduce' })

for (const width of [360, 412]) {
  test(`the close sheet sits on the grid at ${width}px`, async ({ page }) => {
    const sheet = await openClose(page, width)
    const edge = width - GUTTER

    expect((await boxOf(sheet.locator('.psheet-title'))).x).toBeCloseTo(
      GUTTER,
      0,
    )
    for (const chevron of await sheet.locator('.psheet-row__chevron').all()) {
      expect(right(await boxOf(chevron))).toBeCloseTo(edge, 0)
    }
    for (const amount of await sheet.locator('.psheet-amount').all()) {
      expect(right(await boxOf(amount))).toBeCloseTo(width - AMOUNT_END, 0)
    }
    const total = await boxOf(sheet.locator('.psheet-total__value'))
    expect(right(total)).toBeCloseTo(width - AMOUNT_END, 0)
    expect(
      right(await boxOf(sheet.locator('.close-action__disc'))),
    ).toBeCloseTo(edge, 0)

    const pills = await boxOf(sheet.locator('.psheet-pills'))
    const head = await boxOf(sheet.locator('.psheet-tablehead > span'))
    expect(head.y - bottom(pills)).toBeCloseTo(GROUP_GAP, 0)
    const action = await boxOf(sheet.locator('.close-action').last())
    expect(total.y - bottom(action)).toBeCloseTo(GROUP_GAP, 0)
    const help = await boxOf(sheet.locator('.psheet-help'))
    const primary = await boxOf(sheet.locator('.psheet-primary'))
    expect(primary.y - bottom(help)).toBeCloseTo(GROUP_GAP, 0)
    const secondary = await boxOf(sheet.locator('.psheet-secondary'))
    expect(secondary.y - bottom(primary)).toBeCloseTo(BUTTON_GAP, 0)

    expect(
      (await boxOf(sheet.locator('.psheet-storepill'))).height,
    ).toBeCloseTo(PILL, 0)
    expect(
      (await boxOf(sheet.locator('.store-select__control'))).height,
    ).toBeGreaterThanOrEqual(HIT_MIN)
    expect(
      (await boxOf(sheet.locator('label.psheet-pill'))).height,
    ).toBeCloseTo(PILL, 0)
    expect(
      (await boxOf(sheet.locator('.psheet-pill__date'))).height,
    ).toBeGreaterThanOrEqual(HIT_MIN)
    const chip = sheet.locator('.weight-chip')
    await expect(chip).toHaveCount(1)
    expect(await tapsOutside(chip, 5)).toEqual([true, true])
  })

  test(`the line editor sits on the grid at ${width}px`, async ({ page }) => {
    const sheet = await openClose(page, width)
    await sheet.locator('.psheet-row__open').first().click()
    await expect(sheet.locator('.adjust-sheet__body')).toBeVisible()

    const text = await boxOf(sheet.locator('.adjust-linetotal__label'))
    nearPixel(text.x, FIELD_TEXT)
    const value = await boxOf(sheet.locator('.adjust-linetotal__value'))
    nearPixel(right(value), width - FIELD_TEXT)
    const pack = await boxOf(sheet.locator('.pack-field__add-text'))
    nearPixel(pack.x, FIELD_TEXT)

    const brand = await boxOf(sheet.locator('.adjust-field').last())
    const done = await boxOf(sheet.locator('.psheet-primary'))
    expect(done.y - bottom(brand)).toBeCloseTo(GROUP_GAP, 0)
    const remove = await boxOf(sheet.locator('.adjust-sheet__remove'))
    expect(remove.y - bottom(done)).toBeCloseTo(BUTTON_GAP, 0)
  })
}
