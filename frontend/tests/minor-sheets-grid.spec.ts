import type { Locator, Page } from '@playwright/test'
import {
  expect,
  hidePrimingCard,
  SEED_LISTS,
  serveReceiptConsent,
  test,
} from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const GUTTER = 16
const GROUP_GAP = 24
const BTN_GAP = 8
const HIT_MIN = 44
const HIT_TAP = 48
const ROW_MIN = 52
const LABEL_X = GUTTER + 20 + 12

async function boxOf(locator: Locator) {
  const b = await locator.first().boundingBox()
  expect(b).not.toBeNull()
  return b ?? { x: 0, y: 0, width: 0, height: 0 }
}

async function contentLeftOf(locator: Locator) {
  return locator.first().evaluate((el) => {
    const r = el.getBoundingClientRect()
    const cs = el.ownerDocument.defaultView!.getComputedStyle(el)
    return r.left + parseFloat(cs.paddingLeft)
  })
}

const right = (b: { x: number; width: number }) => b.x + b.width
const bottom = (b: { y: number; height: number }) => b.y + b.height
const midY = (b: { y: number; height: number }) => b.y + b.height / 2

async function openDashboard(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1000 })
  await page.goto('/')
  await expect(page.getByLabel(SEED_LISTS[0].name)).toBeVisible()
}

async function openList(page: Page, width: number) {
  await hidePrimingCard(page)
  await page.setViewportSize({ width, height: 1200 })
  await page.goto(`/lists/${LIST_ID}`)
  await expect(page.locator('.item-card').first()).toBeVisible()
}

test.use({ reducedMotion: 'reduce' })

for (const width of [360, 412]) {
  test(`CreateListSheet sits on the grid at ${width}px`, async ({ page }) => {
    await openDashboard(page, width)
    await page.getByRole('button', { name: 'Nueva lista' }).click()
    const sheet = page.locator('.create-list-sheet')
    await expect(sheet).toBeVisible()

    const edge = width - GUTTER
    const title = await boxOf(sheet.locator('.create-list-sheet__title'))
    const emojiTile = await boxOf(
      sheet.locator('.create-list-sheet__emoji-tile'),
    )
    const nameInput = await boxOf(sheet.locator('.create-list-sheet__name'))
    const submit = await boxOf(sheet.locator('.create-list-sheet__submit'))

    expect(
      await contentLeftOf(sheet.locator('.create-list-sheet__title')),
    ).toBeCloseTo(GUTTER, 0)
    expect(emojiTile.x).toBeCloseTo(GUTTER, 0)
    expect(right(nameInput)).toBeCloseTo(edge, 0)
    expect(nameInput.height).toBeGreaterThanOrEqual(HIT_TAP)
    expect(emojiTile.y - bottom(title)).toBeCloseTo(GROUP_GAP, 0)

    expect(submit.x).toBeCloseTo(GUTTER, 0)
    expect(right(submit)).toBeCloseTo(edge, 0)
    expect(submit.height).toBeCloseTo(HIT_TAP, 0)
    expect(submit.y - bottom(nameInput)).toBeCloseTo(GROUP_GAP, 0)
  })

  test(`ListActionSheet and its sub-steps sit on the grid at ${width}px`, async ({
    page,
  }) => {
    await openList(page, width)
    await page.getByRole('button', { name: /abrir menú/i }).click()
    const sheet = page.locator('.list-action-sheet')
    await expect(sheet).toBeVisible()

    const edge = width - GUTTER
    const emojiTile = await boxOf(sheet.locator('.list-options__emoji-tile'))
    const nameInput = await boxOf(sheet.locator('.list-options__name'))
    expect(emojiTile.x).toBeCloseTo(GUTTER, 0)
    expect(right(nameInput)).toBeCloseTo(edge, 0)

    const emojis = sheet.locator('.list-options__emoji')
    await expect(emojis).toHaveCount(36)
    const firstEmoji = await boxOf(emojis.nth(0))
    const sixthEmoji = await boxOf(emojis.nth(5))
    const lastEmoji = await boxOf(emojis.nth(35))
    expect(firstEmoji.x).toBeCloseTo(GUTTER, 0)
    expect(right(sixthEmoji)).toBeCloseTo(edge, 0)
    expect(right(lastEmoji)).toBeCloseTo(edge, 0)
    expect(firstEmoji.width).toBeGreaterThanOrEqual(HIT_MIN)
    expect(firstEmoji.height).toBeGreaterThanOrEqual(HIT_MIN)

    const rows = sheet.locator('.list-options__row')
    const firstRow = await boxOf(rows.first())
    const lastRow = await boxOf(rows.last())
    expect(firstRow.y - bottom(lastEmoji)).toBeCloseTo(GROUP_GAP, 0)

    const firstIcon = await boxOf(
      rows.first().locator('.list-options__row-icon'),
    )
    const firstLabel = await boxOf(
      rows.first().locator('.list-options__row-label'),
    )
    const firstSwitch = await boxOf(
      rows.first().locator('.list-options__switch'),
    )
    expect(firstIcon.x).toBeCloseTo(GUTTER, 0)
    expect(firstLabel.x).toBeCloseTo(LABEL_X, 0)
    expect(right(firstSwitch)).toBeCloseTo(edge, 0)

    const switchHits = await rows
      .first()
      .locator('.list-options__switch')
      .evaluate(
        (el, reach) => {
          const r = el.getBoundingClientRect()
          const midY = r.top + r.height / 2
          return [midY - reach, midY + reach].map((y) => {
            const hit = el.ownerDocument.elementFromPoint(
              r.left + r.width / 2,
              y,
            )
            return hit === el || el.contains(hit)
          })
        },
        HIT_MIN / 2 - 1,
      )
    expect(switchHits).toEqual([true, true])

    const deleteBtn = await boxOf(sheet.locator('.list-options__delete'))
    expect(deleteBtn.y - bottom(lastRow)).toBeCloseTo(GROUP_GAP, 0)
    expect(deleteBtn.height).toBeGreaterThanOrEqual(HIT_MIN)

    await sheet.getByRole('button', { name: /tiendas/i }).click()
    const storeRow = await boxOf(sheet.locator('.list-options__store-row'))
    const storeName = await boxOf(sheet.locator('.list-options__store-name'))
    const storePencil = await boxOf(
      sheet.locator('.list-options__store-pencil'),
    )
    expect(
      await contentLeftOf(sheet.locator('.list-options__sub-title')),
    ).toBeCloseTo(GUTTER, 0)
    expect(storeName.x).toBeCloseTo(GUTTER, 0)
    expect(right(storePencil)).toBeCloseTo(edge, 0)
    expect(storeRow.height).toBeGreaterThanOrEqual(ROW_MIN)

    await sheet.locator('.list-options__store-row').first().click()
    const editingRow = await boxOf(
      sheet.locator('.list-options__store-row--editing'),
    )
    const storeInput = await boxOf(sheet.locator('.list-options__store-input'))
    expect(storeInput.x).toBeCloseTo(GUTTER, 0)
    expect(right(storeInput)).toBeCloseTo(edge, 0)
    expect(storeInput.height).toBeGreaterThanOrEqual(HIT_MIN)
    expect(editingRow.height).toBeCloseTo(storeRow.height, 0)

    await page.keyboard.press('Escape')
    await sheet.locator('.list-options__delete').click()
    const warning = await boxOf(sheet.locator('.list-action-sheet__warning'))
    const confirmBtn = await boxOf(
      sheet.locator('.list-action-sheet__confirm-btn'),
    )
    const cancelBtn = await boxOf(
      sheet.locator('.list-action-sheet__cancel-btn'),
    )
    expect(
      await contentLeftOf(sheet.locator('.list-options__sub-title')),
    ).toBeCloseTo(GUTTER, 0)
    expect(
      await contentLeftOf(sheet.locator('.list-action-sheet__warning')),
    ).toBeCloseTo(GUTTER, 0)
    expect(confirmBtn.x).toBeCloseTo(GUTTER, 0)
    expect(right(confirmBtn)).toBeCloseTo(edge, 0)
    expect(confirmBtn.height).toBeCloseTo(HIT_TAP, 0)
    expect(confirmBtn.y - bottom(warning)).toBeCloseTo(GROUP_GAP, 0)
    expect(cancelBtn.x).toBeCloseTo(GUTTER, 0)
    expect(right(cancelBtn)).toBeCloseTo(edge, 0)
    expect(cancelBtn.height).toBeCloseTo(HIT_MIN, 0)
    expect(cancelBtn.y - bottom(confirmBtn)).toBeCloseTo(BTN_GAP, 0)
  })

  test(`FeedbackSheet sits on the grid at ${width}px`, async ({ page }) => {
    await openDashboard(page, width)
    await page.getByRole('button', { name: 'Ajustes' }).click()
    await page.getByRole('button', { name: /contar algo al equipo/i }).click()
    const sheet = page.locator('.feedback-sheet')
    await expect(sheet).toBeVisible()

    const edge = width - GUTTER
    const title = await boxOf(sheet.locator('.feedback-sheet__title'))
    const firstField = await boxOf(
      sheet.locator('.feedback-sheet__field').nth(0),
    )
    const textarea = await boxOf(sheet.locator('textarea'))
    const emailInput = await boxOf(sheet.locator('input[type="email"]'))
    const submit = await boxOf(sheet.locator('.feedback-sheet__primary'))

    expect(title.x).toBeCloseTo(GUTTER, 0)
    expect(firstField.y - bottom(title)).toBeCloseTo(GROUP_GAP, 0)
    expect(textarea.x).toBeCloseTo(GUTTER, 0)
    expect(right(textarea)).toBeCloseTo(edge, 0)
    expect(emailInput.x).toBeCloseTo(GUTTER, 0)
    expect(right(emailInput)).toBeCloseTo(edge, 0)
    expect(emailInput.height).toBeGreaterThanOrEqual(HIT_MIN)
    expect(submit.x).toBeCloseTo(GUTTER, 0)
    expect(right(submit)).toBeCloseTo(edge, 0)
    expect(submit.height).toBeCloseTo(HIT_TAP, 0)
    expect(submit.y - bottom(emailInput)).toBeCloseTo(GROUP_GAP, 0)
  })

  test(`ReceiptConsentSheet sits on the grid at ${width}px`, async ({
    page,
  }) => {
    await serveReceiptConsent(page, null)
    await openList(page, width)
    await page.getByRole('button', { name: /abrir menú/i }).click()
    await page.getByRole('button', { name: 'Escanear ticket' }).click()
    const sheet = page.locator('.receipt-consent-sheet')
    await expect(sheet).toBeVisible()

    const edge = width - GUTTER
    const icon = await boxOf(sheet.locator('.receipt-consent__icon'))
    const title = await boxOf(sheet.locator('.receipt-consent__title'))
    const lastBody = await boxOf(sheet.locator('.receipt-consent__body').last())
    const accept = await boxOf(sheet.locator('.receipt-consent__accept'))
    const decline = await boxOf(sheet.locator('.receipt-consent__decline'))

    expect(icon.x).toBeCloseTo(GUTTER, 0)
    expect(title.x).toBeCloseTo(GUTTER, 0)
    expect(lastBody.x).toBeCloseTo(GUTTER, 0)
    expect(accept.x).toBeCloseTo(GUTTER, 0)
    expect(right(accept)).toBeCloseTo(edge, 0)
    expect(accept.height).toBeCloseTo(HIT_TAP, 0)
    expect(accept.y - bottom(lastBody)).toBeCloseTo(GROUP_GAP, 0)
    expect(decline.x).toBeCloseTo(GUTTER, 0)
    expect(right(decline)).toBeCloseTo(edge, 0)
    expect(decline.height).toBeCloseTo(HIT_MIN, 0)
    expect(decline.y - bottom(accept)).toBeCloseTo(BTN_GAP, 0)
  })

  test(`ItemActionSheet sits on the grid at ${width}px`, async ({ page }) => {
    await openList(page, width)
    const moreBtn = page
      .locator('.item-card')
      .first()
      .getByRole('button', { name: /más opciones/i })
    await moreBtn.focus()
    await moreBtn.press('Enter')
    const sheet = page.locator('.item-action-sheet')
    await expect(sheet).toBeVisible()

    const row = await boxOf(sheet.locator('.item-actions__row'))
    const icon = await boxOf(sheet.locator('.item-actions__icon'))
    const label = await boxOf(sheet.locator('.item-actions__label'))

    expect(
      await contentLeftOf(sheet.locator('.item-actions__title')),
    ).toBeCloseTo(GUTTER, 0)
    expect(icon.x).toBeCloseTo(GUTTER, 0)
    expect(label.x).toBeCloseTo(LABEL_X, 0)
    expect(row.height).toBeGreaterThanOrEqual(ROW_MIN)
    expect(Math.abs(midY(icon) - midY(label))).toBeLessThanOrEqual(1)
  })
}
