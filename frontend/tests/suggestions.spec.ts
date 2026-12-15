import type { DueSuggestion } from '../src/types'
import { awaitPrimingCard, expect, SEED_LISTS, test } from './fixtures'

const LECHE: DueSuggestion = {
  name: 'Leche',
  brand: null,
  avg_quantity: null,
  stores: [],
  days_overdue: 2,
  days_since_last: 9,
  median_interval_days: 7,
  dismissal_ttl_days: 7,
}

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('a swiped «Sueles comprar» suggestion leaves the list', async ({
    page,
  }) => {
    const listId = SEED_LISTS[0].id
    await page.route(
      `http://localhost:8000/lists/${listId}/due-suggestions`,
      (route) => route.fulfill({ json: [LECHE] }),
    )
    await page.goto(`/lists/${listId}`)
    await awaitPrimingCard(page)

    const accept = page.getByRole('button', { name: 'Añadir Leche' })
    await expect(accept).toBeVisible()
    const box = await accept.boundingBox()
    if (!box) throw new Error('suggestion row has no box')
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width - 20, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 60, y, { steps: 4 })
    await page.mouse.move(box.x + 10, y, { steps: 8 })
    await page.mouse.up()

    await expect(page.locator('.suggestion-row')).toHaveCount(0)
  })
})

test('a «Sueles comprar» row sits on the pending rows’ columns', async ({
  page,
}) => {
  const listId = SEED_LISTS[0].id
  await page.route(
    `http://localhost:8000/lists/${listId}/due-suggestions`,
    (route) => route.fulfill({ json: [LECHE] }),
  )
  await page.goto(`/lists/${listId}`)
  await awaitPrimingCard(page)

  const box = async (selector: string) => {
    const b = await page.locator(selector).first().boundingBox()
    expect(b).not.toBeNull()
    return b ?? { x: 0, y: 0, width: 0, height: 0 }
  }
  const pending = '.item-card--pending'
  const suggestion = '.suggestion-row'
  const [circle, name, chevron, dashed, suggested, suggestedChevron, text] =
    await Promise.all([
      box(`${pending} .item-card__circle`),
      box(`${pending} .item-card__name`),
      box(`${pending} .item-card__chevron`),
      box(`${suggestion} .suggestion-row__circle`),
      box(`${suggestion} .suggestion-row__name`),
      box(`${suggestion} .suggestion-row__chevron`),
      box(`${suggestion} .suggestion-row__text`),
    ])
  const midY = (b: { y: number; height: number }) => b.y + b.height / 2

  expect(dashed.x).toBe(circle.x)
  expect(suggested.x).toBe(name.x)
  expect(suggestedChevron.x).toBe(chevron.x)
  expect(Math.abs(midY(dashed) - midY(text))).toBeLessThanOrEqual(0.5)
  expect(Math.abs(midY(suggestedChevron) - midY(text))).toBeLessThanOrEqual(0.5)
})
