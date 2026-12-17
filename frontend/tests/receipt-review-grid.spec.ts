import type { Locator, Page } from '@playwright/test'
import path from 'node:path'
import {
  awaitPrimingCard,
  expect,
  mockGeminiReceiptParse,
  SEED_ITEMS,
  SEED_LISTS,
  SEED_RECEIPT_RESULT,
  test,
} from './fixtures'

const ADD_STORE = '__add_store__'
const LIST_ID = SEED_LISTS[0].id
const ITEM_CAFE = SEED_ITEMS[LIST_ID][1]
const ITEM_LECHE = SEED_ITEMS[LIST_ID][0]
const RECEIPT_IMAGE = path.join(
  import.meta.dirname,
  '../public/transparent.png',
)
const GUTTER = 16
const LEAD = 34
const AMOUNT_END = 2 * GUTTER + 14
const GROUP_GAP = 24
const BUTTON_GAP = 8
const HIT_MIN = 44
const BUTTON = 48

const unitLine = (name: string, price: number) => ({
  name,
  price_type: 'UNIT' as const,
  unit_price: price,
  quantity: null,
  line_total: price,
})

const PARSED_RECEIPT = {
  store: 'Mercadona',
  receipt_date: '2026-07-10',
  receipt_total: 4.35,
  lines: [
    unitLine('Leche Hacendado', 0.75),
    unitLine('Cafe molido Nescafe', 2.6),
    unitLine('Pan integral', 1.0),
  ],
}

async function boxOf(locator: Locator) {
  const b = await locator.first().boundingBox()
  expect(b).not.toBeNull()
  return b ?? { x: 0, y: 0, width: 0, height: 0 }
}

const nearPixel = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1)

const right = (b: { x: number; width: number }) => b.x + b.width
const bottom = (b: { y: number; height: number }) => b.y + b.height
const middle = (b: { y: number; height: number }) => b.y + b.height / 2
const centre = (b: { x: number; width: number }) => b.x + b.width / 2

function textStart(locator: Locator) {
  return locator.first().evaluate((el) => {
    const cs = el.ownerDocument.defaultView!.getComputedStyle(el)
    return (
      el.getBoundingClientRect().left +
      parseFloat(cs.borderLeftWidth) +
      parseFloat(cs.paddingLeft)
    )
  })
}

async function hitBox(target: Locator) {
  const b = await boxOf(target)
  const cx = centre(b)
  const cy = middle(b)
  const reach = HIT_MIN / 2 - 1
  return target.evaluate(
    (el, points) =>
      points.map(([x, y]) =>
        el.contains(el.ownerDocument.elementFromPoint(x, y)),
      ),
    [
      [cx, cy - reach],
      [cx, cy + reach],
      [cx - reach, cy],
      [cx + reach, cy],
    ],
  )
}

async function gotoList(page: Page, width: number) {
  await page.clock.setFixedTime(new Date('2026-07-12T10:00:00Z'))
  await page.setViewportSize({ width, height: 1400 })
  await page.goto(`/lists/${LIST_ID}`)
  await expect(page.getByText(ITEM_CAFE.name)).toBeVisible()
  await awaitPrimingCard(page)
}

async function uploadReceipt(page: Page) {
  await page.getByRole('button', { name: 'Abrir menú' }).click()
  await page
    .locator('.list-action-sheet')
    .getByRole('button', { name: 'Escanear ticket' })
    .click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Elegir de galería' }).click()
  await (await chooser).setFiles(RECEIPT_IMAGE)
}

test.use({ reducedMotion: 'reduce' })

for (const width of [360, 412]) {
  test(`the receipt review sits on the grid at ${width}px`, async ({
    page,
  }) => {
    await gotoList(page, width)
    for (const name of [ITEM_LECHE.name, ITEM_CAFE.name]) {
      await page
        .locator('.item-card')
        .filter({ hasText: name })
        .getByRole('checkbox', { name: 'Marcar como comprado' })
        .click()
    }
    await mockGeminiReceiptParse(page, PARSED_RECEIPT)
    await uploadReceipt(page)
    const sheet = page.locator('.modal-sheet.rss')
    await expect(sheet.locator('.psheet-row')).toHaveCount(3)
    const edge = width - GUTTER

    const thumb = await boxOf(sheet.locator('.rss-thumb'))
    nearPixel(thumb.x, GUTTER)
    nearPixel(thumb.width, LEAD)
    const title = await boxOf(sheet.locator('.psheet-title'))
    const head = await boxOf(sheet.locator('.psheet-head__main'))
    nearPixel(middle(head), middle(thumb))
    nearPixel(title.x, GUTTER + LEAD + GUTTER)

    const leadCentre = GUTTER + LEAD / 2
    nearPixel(centre(await boxOf(sheet.locator('.rss-selectall'))), leadCentre)
    for (const check of await sheet.locator('.rss-row__check').all()) {
      nearPixel(centre(await boxOf(check)), leadCentre)
      expect(await hitBox(check.locator('..'))).toEqual([
        true,
        true,
        true,
        true,
      ])
    }
    expect(await hitBox(sheet.locator('.rss-selectall'))).toEqual([
      true,
      true,
      true,
      true,
    ])
    const tablehead = await boxOf(sheet.locator('.psheet-tablehead'))
    const firstRow = sheet.locator('.psheet-row').first()
    expect(
      await firstRow.evaluate(
        (el, [x, y]) => el.contains(el.ownerDocument.elementFromPoint(x, y)),
        [leadCentre, bottom(tablehead) + 1],
      ),
    ).toBe(true)
    const thumbHit = await hitBox(sheet.locator('.rss-thumb'))
    expect(thumbHit.slice(2)).toEqual([true, true])

    for (const ocr of await sheet.locator('.rss-ocr').all()) {
      nearPixel((await boxOf(ocr)).x, title.x)
    }
    nearPixel(
      (await boxOf(sheet.locator('.psheet-tablehead > span').first())).x,
      title.x,
    )
    for (const amount of await sheet.locator('.psheet-amount').all()) {
      nearPixel(right(await boxOf(amount)), width - AMOUNT_END)
    }
    nearPixel(
      right(await boxOf(sheet.locator('.psheet-total__value'))),
      width - AMOUNT_END,
    )
    for (const chevron of await sheet.locator('.psheet-row__chevron').all()) {
      nearPixel(right(await boxOf(chevron)), edge)
    }

    const pills = await boxOf(sheet.locator('.psheet-pills'))
    const label = await boxOf(sheet.locator('.psheet-tablehead > span'))
    nearPixel(label.y - bottom(pills), GROUP_GAP)
    const help = await boxOf(sheet.locator('.psheet-help'))
    const notice = await boxOf(sheet.locator('.psheet-notice'))
    nearPixel(notice.y - bottom(help), GROUP_GAP)
    const primary = await boxOf(sheet.locator('.psheet-primary'))
    const secondary = await boxOf(sheet.locator('.psheet-secondary'))
    nearPixel(secondary.y - bottom(primary), BUTTON_GAP)
  })

  test(`the line resolve step sits on the grid at ${width}px`, async ({
    page,
  }) => {
    await gotoList(page, width)
    await mockGeminiReceiptParse(page, PARSED_RECEIPT)
    await page.route(new RegExp(`/lists/${LIST_ID}/receipt$`), (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          ...SEED_RECEIPT_RESULT,
          matched: [SEED_RECEIPT_RESULT.matched[1]],
        }),
      }),
    )
    await uploadReceipt(page)
    const sheet = page.locator('.modal-sheet.rss')
    await sheet
      .locator('.psheet-row')
      .filter({ hasText: 'PAN INTEGRAL' })
      .locator('.rss-ocr')
      .click()
    await expect(sheet.locator('.rss-pending__row')).not.toHaveCount(0)
    const edge = width - GUTTER

    const raw = await boxOf(sheet.locator('.rss-ticketline__raw'))
    const qtyLabel = await boxOf(sheet.locator('.qtyprice-field__label'))
    nearPixel(qtyLabel.y - bottom(raw), GROUP_GAP)
    const qtyGroup = await boxOf(sheet.locator('.rss-qtyprice'))
    const pending = await boxOf(sheet.locator('.rss-pending .psheet-label'))
    nearPixel(pending.y - bottom(qtyGroup), GROUP_GAP)
    const lastRow = await boxOf(sheet.locator('.rss-pending__row').last())
    const create = await boxOf(sheet.locator('.rss-create .psheet-label'))
    nearPixel(create.y - bottom(lastRow), GROUP_GAP)
    const helpRow = await boxOf(sheet.locator('.rss-create__help'))
    const assign = await boxOf(sheet.locator('.psheet-primary'))
    nearPixel(assign.y - bottom(helpRow), GROUP_GAP)

    nearPixel(
      await textStart(sheet.locator('.rss-create__input')),
      await textStart(sheet.locator('.qtyprice__qty')),
    )
    const helpLink = await boxOf(sheet.locator('.rss-create__help-link'))
    nearPixel(right(helpLink), edge)
    expect(helpLink.height).toBeGreaterThanOrEqual(HIT_MIN)
  })

  test(`the unreadable ticket sits on the grid at ${width}px`, async ({
    page,
  }) => {
    await gotoList(page, width)
    await mockGeminiReceiptParse(page, {
      store: 'Carrefour',
      receipt_date: '2026-07-10',
      receipt_total: 41.6,
      lines: [],
    })
    await uploadReceipt(page)
    const sheet = page.locator('.modal-sheet.rill')
    await expect(sheet).toBeVisible()

    const thumb = await boxOf(sheet.locator('.rill-head__thumb'))
    nearPixel(thumb.x, GUTTER)
    nearPixel(thumb.width, LEAD)
    const text = await boxOf(sheet.locator('.rill-head__text'))
    nearPixel(middle(text), middle(thumb))

    const card = await boxOf(sheet.locator('.rill-card'))
    nearPixel(card.y - bottom(text), GROUP_GAP)
    const fields = sheet.locator('.rill-field')
    const first = await boxOf(fields.first())
    const last = await boxOf(fields.last())
    const inset = first.x - card.x
    nearPixel(first.y - card.y, inset)
    nearPixel(bottom(card) - bottom(last), inset)
    nearPixel(right(card) - right(first), inset)
    for (const pill of await sheet.locator('.rill-pill').all()) {
      expect(await hitBox(pill)).toEqual([true, true, true, true])
    }

    const buttons = await sheet.locator('.rill-btn').all()
    nearPixel((await boxOf(buttons[0])).y - bottom(card), GROUP_GAP)
    for (let i = 0; i < buttons.length; i++) {
      const b = await boxOf(buttons[i])
      nearPixel(b.height, BUTTON)
      if (i > 0) {
        nearPixel(b.y - bottom(await boxOf(buttons[i - 1])), BUTTON_GAP)
      }
    }
    const tips = await boxOf(sheet.locator('.rill-tips__eyebrow'))
    nearPixel(tips.y - bottom(await boxOf(buttons[2])), GROUP_GAP)
  })

  test(`«Guardar un ticket» sits on the grid at ${width}px`, async ({
    page,
  }) => {
    await gotoList(page, width)
    await page.locator('.stack__door--action').click()
    const sheet = page.locator('.save-sheet')
    await expect(sheet).toBeVisible()

    const subtitle = await boxOf(sheet.locator('.save-sheet__subtitle'))
    const scan = await boxOf(sheet.locator('.save-sheet__scan'))
    nearPixel(scan.x, GUTTER)
    nearPixel(right(scan), width - GUTTER)
    nearPixel(scan.y - bottom(subtitle), GROUP_GAP)
    const store = await boxOf(sheet.locator('.save-field__label'))
    nearPixel(store.y - bottom(scan), GROUP_GAP)
    const total = await boxOf(sheet.locator('.save-total'))
    const save = await boxOf(sheet.locator('.save-sheet__save'))
    nearPixel(save.y - bottom(total), GROUP_GAP)
    nearPixel(right(total), width - GUTTER)

    await sheet.locator('.store-select__control').selectOption(ADD_STORE)
    const back = await boxOf(sheet.locator('.save-sheet__back'))
    nearPixel(back.x, 12)
    expect(back.height).toBeGreaterThanOrEqual(HIT_MIN)
    nearPixel(
      await textStart(sheet.locator('.save-field__box')),
      GUTTER + 1.5 + 12,
    )
  })
}
