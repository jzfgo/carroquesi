import type { Page } from '@playwright/test'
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
      for (let a = box.parentElement; a && a !== document.body; a = a.parentElement) {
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
  expect(await rowLeft()).toBe(leftAtDefault)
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
