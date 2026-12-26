import type { Page } from '@playwright/test'
import {
  expect,
  expectScreenshot,
  hidePrimingCard,
  SEED_ITEMS,
  SEED_LISTS,
  test,
} from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const CAFE = SEED_ITEMS[LIST_ID][1]

const PACKS = {
  l1: { count: 1, content: 1, unit: 'l' },
  l15: { count: 1, content: 1.5, unit: 'l' },
  mini: { count: 6, content: 200, unit: 'ml' },
}

const MILK: [string, string | null, string, number, keyof typeof PACKS][] = [
  ['2026-12-21', 'Central Lechera Asturiana', 'Mercadona', 1.97, 'l15'],
  ['2026-12-20', 'Central Lechera Asturiana', 'Ahorramas', 2.35, 'mini'],
  ['2026-12-20', 'Río', 'Ahorramas', 1.02, 'l1'],
  ['2026-12-12', 'Central Lechera Asturiana', 'Mercadona', 1.71, 'mini'],
  ['2026-11-30', 'Central Lechera Asturiana', 'Ahorramas', 1.97, 'l15'],
  ['2026-11-19', 'Central Lechera Asturiana', 'ALDI', 1.97, 'l15'],
  ['2026-11-12', 'Central Lechera Asturiana', 'Mercadona', 1.97, 'l15'],
  ['2026-11-03', 'Central Lechera Asturiana', 'Ahorramas', 1.97, 'l15'],
  ['2026-10-31', 'Alipende', 'Ahorramas', 0.96, 'l1'],
  ['2026-10-21', null, 'Ahorramas', 1.89, 'l15'],
  ['2026-10-15', 'Central Lechera Asturiana', 'Mercadona', 1.89, 'l15'],
  ['2026-10-11', 'Pascual', 'Ahorramas', 1.79, 'l15'],
  ['2026-10-07', null, 'Mercadona', 1.29, 'l1'],
  ['2026-09-30', null, 'Mercadona', 1.29, 'l1'],
  ['2026-09-26', 'Central Lechera Asturiana', 'Ahorramas', 2.35, 'mini'],
  ['2026-09-26', 'Lauki', 'Ahorramas', 1.05, 'l1'],
  ['2026-08-02', 'Río', 'Ahorramas', 1.02, 'l1'],
  ['2026-07-28', null, 'Mercadona', 1.29, 'l1'],
  ['2026-07-25', null, 'Ahorramas', 1.02, 'l1'],
  ['2026-07-21', null, 'Ahorramas', 1.05, 'l1'],
  ['2026-07-18', null, 'Ahorramas', 1.05, 'l1'],
  ['2026-07-15', null, 'Mercadona', 1.24, 'l1'],
  ['2026-07-12', null, 'Ahorramas', 1.14, 'l1'],
  ['2026-06-23', null, 'Mercadona', 1.29, 'l1'],
  ['2026-06-17', 'Lauki', 'Ahorramas', 1.05, 'l1'],
  ['2026-06-07', 'Río', 'Ahorramas', 1.04, 'l1'],
  ['2026-06-01', 'Central Lechera Asturiana', 'Mercadona', 1.29, 'l1'],
  ['2026-05-25', 'Lauki', 'Ahorramas', 1.04, 'l1'],
  ['2026-05-19', 'Lauki', 'Ahorramas', 1.04, 'l1'],
  ['2026-04-25', 'Lauki', 'Ahorramas', 1.04, 'l1'],
  ['2026-04-20', 'Lauki', 'Ahorramas', 1.04, 'l1'],
  ['2026-04-15', 'Central Lechera Asturiana', 'Mercadona', 1.29, 'l1'],
  ['2026-04-11', 'Central Lechera Asturiana', 'Mercadona', 1.99, 'l15'],
]

const HISTORY = {
  category: { id: 'en:whole-milks', name: 'Leche entera' },
  store_order: ['ahorramas', 'mercadona', 'aldi'],
  entries: MILK.map(([day, brand, store, amount, pack]) => ({
    name: 'Leche entera',
    brand,
    own: brand === 'Río',
    amount,
    price_per: null,
    store,
    purchased_at: `${day}T11:00:00Z`,
    quantity: null,
    is_sin_precio: false,
    reduced: false,
    price_before: null,
    pack: PACKS[pack],
  })),
}

async function openSheet(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-22T11:00:00Z'))
  await hidePrimingCard(page)
  await page.route(new RegExp(`/items/${CAFE.id}/prices`), (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(HISTORY),
    }),
  )
  await page.goto(`/lists/${LIST_ID}`)
  await page
    .locator('.item-card')
    .filter({ hasText: CAFE.name })
    .locator('.item-card__body')
    .click()
  const sheet = page.locator('.item-ficha-sheet')
  await expect(sheet.locator('button.ficha__last')).toBeVisible()
  return sheet
}

const COLORS = {
  light: ['rgb(37, 125, 224)', 'rgb(244, 114, 48)', 'rgb(0, 184, 148)'],
  dark: ['rgb(51, 140, 237)', 'rgb(231, 102, 36)', 'rgb(0, 168, 136)'],
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} mode`, () => {
    test.use({ colorScheme: theme })

    test('the sheet opens the history of the category', async ({ page }) => {
      const sheet = await openSheet(page)
      await expect(sheet.locator('.ficha__last-amount')).toHaveText(
        /^1,02\s€\/L$/,
      )
      await expectScreenshot(page, `price-block-${theme}.png`)

      await sheet.locator('button.ficha__last').click()
      await expect(
        sheet.locator('.phv__row[aria-expanded="true"]'),
      ).toHaveCount(0)
      const dots = sheet.locator('.phv__dot')
      const [ahorramas, mercadona, aldi] = COLORS[theme]
      await expect(dots.nth(0)).toHaveCSS('background-color', mercadona)
      await expect(dots.nth(1)).toHaveCSS('background-color', ahorramas)
      await expect(dots.nth(2)).toHaveCSS('background-color', aldi)
      await expect
        .poll(() =>
          sheet.evaluate((el) => el.getAnimations({ subtree: true }).length),
        )
        .toBe(0)
      await sheet.getByRole('button', { name: /^Ahorramas/ }).click()
      await expect(sheet.locator('.phv__line--open').first()).toHaveCSS(
        'stroke-width',
        '2.5px',
      )
      await expectScreenshot(page, `price-history-store-${theme}.png`)

      await sheet.getByRole('radio', { name: 'Por marca' }).click()
      await expect(
        sheet.locator('.phv__row[aria-expanded="true"]'),
      ).toHaveCount(0)
      const pill = sheet.locator('.phv__views .pills__pill')
      await expect(pill).toHaveCSS('border-top-width', '0px')
      if (theme === 'dark') {
        await expect(pill).toHaveCSS('box-shadow', 'none')
      } else {
        await expect(pill).not.toHaveCSS('box-shadow', 'none')
      }
      await expectScreenshot(page, `price-history-brand-${theme}.png`)
    })
  })
}

test('the chart draws in 700ms, and nothing blocks a tap meanwhile', async ({
  page,
}) => {
  const sheet = await openSheet(page)
  await sheet.locator('button.ficha__last').click()
  await expect(sheet.locator('.phv__draw')).toHaveCSS(
    'animation-duration',
    '0.7s',
  )
  await sheet.getByRole('radio', { name: '3 meses' }).click()
  await sheet.getByRole('radio', { name: '1 mes' }).click()
  await expect(sheet.getByText(/Más de una semana sin compras/)).toBeVisible()
})

test('the format list closes on a tap outside, and the sheet stays', async ({
  page,
}) => {
  const sheet = await openSheet(page)
  await sheet.locator('button.ficha__last').click()
  await sheet.getByRole('button', { name: /^Formato/ }).click()
  await sheet.getByRole('checkbox', { name: /^1 L/ }).click()
  await expect(sheet.locator('.phv__name')).toHaveText([
    'Ahorramas',
    'Mercadona',
  ])
  await page.mouse.click(5, 5)
  await expect(sheet.getByRole('group', { name: 'Formatos' })).toHaveCount(0)
  await expect(sheet.getByRole('radio', { name: 'Por tienda' })).toBeVisible()
})
