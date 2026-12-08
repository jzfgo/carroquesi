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
