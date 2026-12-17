import type { Page } from '@playwright/test'
import path from 'node:path'
import {
  expect,
  hidePrimingCard,
  mockGeminiReceiptParse,
  SEED_ITEMS,
  SEED_LISTS,
  test,
} from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const CAFE = SEED_ITEMS[LIST_ID][1]
const GUTTER = 16
const RECEIPT_IMAGE = path.join(
  import.meta.dirname,
  '../public/transparent.png',
)

async function openList(page: Page) {
  await hidePrimingCard(page)
  await page.setViewportSize({ width: 412, height: 1400 })
  await page.goto(`/lists/${LIST_ID}`)
  await expect(page.locator('.item-card').first()).toBeVisible()
}

async function preferLargerText(page: Page) {
  await page.addStyleTag({ content: 'html:root { font-size: 200%; }' })
}

async function spilledText(page: Page) {
  return page.evaluate<string[]>(`(() => {
    const contains = (cs) =>
      !['auto', 'scroll'].includes(cs.overflowY) && cs.webkitLineClamp === 'none'
    const spilled = []
    for (const el of document.body.querySelectorAll('*')) {
      const ownText = [...el.childNodes].some(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim(),
      )
      if (!ownText || el.closest('.sr-only, [aria-hidden="true"]')) continue
      let box = el
      while (getComputedStyle(box).display === 'inline' && box.parentElement)
        box = box.parentElement
      const r = box.getBoundingClientRect()
      if (r.width <= 1 || r.height <= 1) continue
      for (
        let child = box, a = box.parentElement;
        a && a !== document.body && getComputedStyle(child).position !== 'fixed';
        child = a, a = a.parentElement
      ) {
        const ar = a.getBoundingClientRect()
        if (contains(getComputedStyle(a)) && (r.top < ar.top - 1 || r.bottom > ar.bottom + 1)) {
          spilled.push(el.className + ' in ' + a.className)
          break
        }
      }
    }
    return spilled
  })()`)
}

test.use({ reducedMotion: 'reduce' })

test('type follows the root size and geometry does not', async ({ page }) => {
  await openList(page)
  const title = page.locator('.list-header__title')
  const firstRow = page.locator('.item-card').first()
  const fontSize = () =>
    title.evaluate((el) =>
      parseFloat(el.ownerDocument.defaultView!.getComputedStyle(el).fontSize),
    )
  const rowLeft = async () => (await firstRow.boundingBox())?.x

  expect(await fontSize()).toBe(26)
  const leftAtDefault = await rowLeft()

  await preferLargerText(page)

  expect(await fontSize()).toBe(52)
  expect(await rowLeft()).toBeCloseTo(leftAtDefault!, 0)
  expect(
    await page
      .locator('.list-header')
      .evaluate((el) =>
        parseFloat(
          el.ownerDocument.defaultView!.getComputedStyle(el).paddingLeft,
        ),
      ),
  ).toBe(GUTTER)
})

test('no text spills out of its box at 200% on the list', async ({ page }) => {
  await openList(page)
  await preferLargerText(page)
  expect(await spilledText(page)).toEqual([])
})

test('no text spills out of its box at 200% in the ficha', async ({ page }) => {
  await openList(page)
  await preferLargerText(page)
  await page
    .locator('.item-card')
    .filter({ hasText: CAFE.name })
    .locator('.item-card__body')
    .click()
  await expect(page.locator('.item-ficha-sheet .ficha__title')).toBeVisible()
  expect(await spilledText(page)).toEqual([])
})

test('no text spills out of its box at 200% on the dashboard', async ({
  page,
}) => {
  await hidePrimingCard(page)
  await page.setViewportSize({ width: 412, height: 1400 })
  await page.goto('/')
  await expect(page.locator('.list-card').first()).toBeVisible()
  await preferLargerText(page)
  expect(await spilledText(page)).toEqual([])
})

test('no text spills out of its box at 200% in the receipt review', async ({
  page,
}) => {
  await openList(page)
  await mockGeminiReceiptParse(page, {
    store: 'Mercadona',
    receipt_date: '2026-07-10',
    receipt_total: 2.6,
    lines: [
      {
        name: 'Cafe molido Nescafe',
        price_type: 'UNIT',
        unit_price: 2.6,
        quantity: null,
        line_total: 2.6,
      },
    ],
  })
  await page.getByRole('button', { name: 'Abrir menú' }).click()
  await page
    .locator('.list-action-sheet')
    .getByRole('button', { name: 'Escanear ticket' })
    .click()
  const fileChooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Elegir de galería' }).click()
  await (await fileChooser).setFiles(RECEIPT_IMAGE)
  await expect(
    page.locator('.modal-sheet.rss .psheet-row').first(),
  ).toBeVisible()
  await preferLargerText(page)
  expect(await spilledText(page)).toEqual([])
})
