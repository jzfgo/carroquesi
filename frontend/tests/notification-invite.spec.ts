import type { Page } from '@playwright/test'
import {
  awaitPrimingCard,
  expect,
  isVisualProject,
  SEED_LISTS,
  serveItems,
  test,
} from './fixtures'

const card = (page: Page) => page.locator('.push-priming')

async function openList(page: Page, width: number, height: number) {
  test.skip(!isVisualProject(), 'the invitation needs the Notification API')
  await page.setViewportSize({ width, height })
  await page.goto(`/lists/${SEED_LISTS[0].id}`)
  await awaitPrimingCard(page)
}

async function box(page: Page, selector: string) {
  const rect = await page.locator(selector).last().boundingBox()
  if (!rect) throw new Error(`${selector} has no box`)
  return rect
}

test.use({ reducedMotion: 'reduce' })

for (const { name, scale } of [
  { name: 'default text', scale: 100 },
  { name: '200% text', scale: 200 },
]) {
  test(`the invitation fits at 320px and never covers the last content, ${name}`, async ({
    page,
  }) => {
    await openList(page, 320, 640)
    await page.addStyleTag({ content: `html:root { font-size: ${scale}%; }` })

    const invite = await box(page, '.push-priming')
    const bar = await box(page, '.smart-input__row')
    expect(invite.x).toBe(bar.x)
    expect(invite.width).toBe(bar.width)
    expect(invite.y + invite.height).toBeLessThanOrEqual(bar.y)
    expect(
      await card(page).evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)
    expect(
      await card(page)
        .locator('.push-priming__text')
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true)

    await page.evaluate('window.scrollTo(0, document.body.scrollHeight)')
    const last = await box(page, '.item-list .paper')
    expect(last.y + last.height).toBeLessThanOrEqual(
      (await box(page, '.push-priming')).y,
    )
  })
}

test('the invitation leaves the blank sheet of an empty list in sight', async ({
  page,
}) => {
  await serveItems(page, SEED_LISTS[0].id, () => [])
  await openList(page, 320, 640)
  const hint = await box(page, '.item-list__blank')
  expect(hint.y + hint.height).toBeLessThanOrEqual(
    (await box(page, '.push-priming')).y,
  )
})

test('the two answers have touch areas of 44px that do not overlap', async ({
  page,
}) => {
  await openList(page, 390, 844)
  const no = await box(page, '.choice-discs__disc--no')
  const yes = await box(page, '.choice-discs__disc--yes')
  const inset = await page
    .locator('.choice-discs__disc--yes')
    .evaluate((el) =>
      parseFloat(
        el.ownerDocument.defaultView!.getComputedStyle(el, '::after').left,
      ),
    )
  const reach = -inset
  expect(yes.width + 2 * reach).toBe(44)
  expect(yes.x - reach).toBeGreaterThanOrEqual(no.x + no.width + reach)
})
