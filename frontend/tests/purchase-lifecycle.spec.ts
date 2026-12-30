import type { Page } from '@playwright/test'
import {
  expect,
  expectScreenshot,
  hidePrimingCard,
  SEED_ITEMS,
  SEED_LISTS,
  serveTrips,
  test,
} from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const ITEM_CAFE = SEED_ITEMS[LIST_ID][1]
const ITEM_LECHE = SEED_ITEMS[LIST_ID][0]
const ITEM_MANTEQUILLA = SEED_ITEMS[LIST_ID][2]

function itemCard(page: Page, name: string) {
  return page.locator('.item-card').filter({ hasText: name })
}

async function gotoList(page: Page) {
  await page.goto(`/lists/${LIST_ID}`)
  await expect(page.getByText(ITEM_CAFE.name)).toBeVisible()
}

async function markPurchased(page: Page, name: string) {
  await itemCard(page, name)
    .getByRole('checkbox', { name: 'Marcar como comprado' })
    .click()
  await expect(
    itemCard(page, name).getByRole('checkbox', {
      name: 'Marcar como no comprado',
    }),
  ).toBeVisible()
}

function stackRecord(page: Page, name: string) {
  return page
    .locator('.stack .trip-card__lines')
    .locator('.item-card')
    .filter({ hasText: name })
}

async function installClosedTrip(page: Page) {
  const records = SEED_ITEMS[LIST_ID].filter((i) => i.purchased)
  const total = records.reduce((sum, i) => sum + (i.price ?? 0), 0)
  const asJson = (value: unknown) => ({
    contentType: 'application/json',
    body: JSON.stringify(value),
  })

  serveTrips(page, LIST_ID, [
    {
      id: 'trip-compra-0710',
      list_id: LIST_ID,
      opened_at: '2026-07-10T09:00:00Z',
      tears_off_at: '2026-07-11T00:00:00Z',
      closed_at: '2026-07-11T00:00:00Z',
      store: 'Mercadona',
      total,
      has_receipt: false,
      receipt: null,
    },
  ])

  await page.route(
    new RegExp(`/items/${ITEM_MANTEQUILLA.id}/prices`),
    (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      return route.fulfill(
        asJson({
          category: null,
          store_order: ['mercadona'],
          entries: [
            {
              item_id: ITEM_MANTEQUILLA.id,
              name: ITEM_MANTEQUILLA.name,
              brand: ITEM_MANTEQUILLA.brand,
              own: true,
              amount: null,
              is_sin_precio: true,
              price_per: null,
              store: 'Mercadona',
              purchased_at: ITEM_MANTEQUILLA.purchased_at,
              quantity: null,
              reduced: false,
              price_before: null,
              pack: null,
            },
          ],
        }),
      )
    },
  )
}

const THEMES = [
  { name: 'light', colorScheme: 'light' as const },
  { name: 'dark', colorScheme: 'dark' as const },
]

const FIXED_NOW = new Date('2026-07-15T10:00:00Z')

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW)
  await hidePrimingCard(page)
})

for (const { name: themeName, colorScheme } of THEMES) {
  test.describe(`${themeName} mode`, () => {
    test.use({ colorScheme })

    test('marking an item purchased moves it to a read-only state', async ({
      page,
    }) => {
      await gotoList(page)
      await markPurchased(page, ITEM_CAFE.name)

      const card = itemCard(page, ITEM_CAFE.name)
      await expect(card).toHaveClass(/item-card--cart/)
      await expectScreenshot(page, `item-purchased-${themeName}.png`)

      await expect(
        card.getByRole('button', { name: ITEM_CAFE.brand ?? '', exact: true }),
      ).toHaveCount(0)
      await expect(card.locator('.item-card__meta')).toContainText(
        ITEM_CAFE.brand ?? '',
      )

      await card.locator('.item-card__body').click()
      const ficha = page.getByRole('dialog', { name: ITEM_CAFE.name })
      await expect(ficha).toBeVisible()
      await expect(ficha.getByRole('button', { name: /nombre/i })).toHaveCount(
        1,
      )
      await expect(
        ficha.getByRole('button', { name: 'Volver a comprar' }),
      ).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(ficha).toBeHidden()

      const moreBtn = card.getByRole('button', { name: /Más opciones/i })
      await moreBtn.focus()
      await page.keyboard.press('Enter')
      const actions = page.getByRole('dialog', { name: ITEM_CAFE.name })
      await expect(actions).toBeVisible()
      await expect(
        actions.getByRole('button', { name: 'Volver a comprar' }),
      ).toBeVisible()
      await expect(
        actions.getByRole('button', { name: 'Eliminar' }),
      ).toBeVisible()
      await page.keyboard.press('Escape')
    })

    test('corrects the price of a bought line; a pending line has none', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const width = page.viewportSize()?.width ?? 0
      await page.setViewportSize({ width, height: 1100 })
      await installClosedTrip(page)
      await gotoList(page)

      await itemCard(page, ITEM_LECHE.name).locator('.item-card__body').click()
      const lecheFicha = page.getByRole('dialog', { name: ITEM_LECHE.name })
      await expect(lecheFicha).toBeVisible()
      await expect(lecheFicha.getByText('En esta compra').first()).toHaveCount(
        0,
      )
      await page.keyboard.press('Escape')
      await expect(lecheFicha).toBeHidden()

      await markPurchased(page, ITEM_CAFE.name)
      await itemCard(page, ITEM_CAFE.name).locator('.item-card__body').click()
      const cafeFicha = page.getByRole('dialog', { name: ITEM_CAFE.name })
      await expect(cafeFicha).toBeVisible()
      await expect(cafeFicha.getByText('En esta compra')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(cafeFicha).toBeHidden()

      await stackRecord(page, ITEM_MANTEQUILLA.name)
        .locator('.item-card__body')
        .click()
      const mantequillaFicha = page.getByRole('dialog', {
        name: ITEM_MANTEQUILLA.name,
      })
      await expect(mantequillaFicha).toBeVisible()
      await expectScreenshot(page, `ficha-bought-${themeName}.png`)
      await mantequillaFicha.getByRole('button', { name: /^precio/i }).click()

      const editor = page.getByRole('dialog', { name: 'Precio' })
      const done = editor.getByRole('button', { name: 'Hecho' })
      const price = editor.getByRole('textbox', { name: 'Precio' })
      await price.fill('')
      await expect(done).toBeDisabled()
      await price.fill('3,50')
      await expectScreenshot(page, `price-editor-${themeName}.png`)
      await done.click()

      await expect(mantequillaFicha).toContainText(/3,50\s€\/ud/)
      const saved = page.waitForRequest(
        (r) =>
          r.method() === 'PATCH' &&
          r.url().endsWith(`/items/${ITEM_MANTEQUILLA.id}`),
      )
      await mantequillaFicha.getByRole('button', { name: 'Guardar' }).click()
      expect((await saved).postDataJSON()).toEqual({
        price: 3.5,
        price_per: null,
      })
      await expect(mantequillaFicha).toBeHidden()
    })

    test('the pencil on an expanded trip opens the correction sheet', async ({
      page,
    }) => {
      await installClosedTrip(page)
      let patched: unknown = null
      await page.route(/\/purchases\/trip-compra-0710$/, (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback()
        patched = route.request().postDataJSON()
        return route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'trip-compra-0710',
            list_id: LIST_ID,
            opened_at: '2026-07-10T09:00:00',
            tears_off_at: '2026-07-11T00:00:00',
            closed_at: '2026-07-11T00:00:00',
            store: 'Mercadona',
            total: 30,
          }),
        })
      })
      await gotoList(page)

      const pencil = page.getByRole('button', { name: 'Corregir la compra' })
      await expect(pencil).toBeVisible()
      await expect(stackRecord(page, ITEM_MANTEQUILLA.name)).toBeVisible()
      const ink3 = await page.evaluate<string>(`(() => {
        const probe = document.createElement('span')
        probe.style.color = 'var(--ink-3)'
        document.querySelector('.trip-card__header').appendChild(probe)
        const color = getComputedStyle(probe).color
        probe.remove()
        return color
      })()`)
      await expect(pencil).toHaveCSS('color', ink3)
      await expectScreenshot(page, `trip-card-correct-${themeName}.png`)

      await pencil.click()
      const sheet = page.getByRole('dialog', { name: 'Corregir la compra' })
      await expect(
        sheet.getByRole('heading', { name: 'Corregir la compra' }),
      ).toBeVisible()
      await expectScreenshot(page, `correct-purchase-sheet-${themeName}.png`)

      await sheet.getByPlaceholder('0,00').fill('30')
      await sheet.getByRole('button', { name: 'Guardar cambios' }).click()
      await expect(sheet).toBeHidden()
      expect(patched).toEqual({ total: 30 })
    })

    test('deleting a purchase asks first, then takes it off the stack', async ({
      page,
    }) => {
      await installClosedTrip(page)
      let deleted = false
      await page.route(/\/purchases\/trip-compra-0710$/, (route) => {
        if (route.request().method() !== 'DELETE') return route.fallback()
        deleted = true
        serveTrips(page, LIST_ID, [])
        return route.fulfill({ status: 204 })
      })
      await page.clock.setFixedTime(new Date('2026-07-15T10:00:00Z'))
      await gotoList(page)

      await page.getByRole('button', { name: 'Corregir la compra' }).click()
      const form = page.getByRole('dialog', { name: 'Corregir la compra' })
      await form.getByPlaceholder('0,00').fill('30')
      await form.getByRole('button', { name: 'Eliminar compra' }).click()

      const confirm = page.getByRole('dialog', {
        name: '¿Eliminar esta compra?',
      })
      const cancel = confirm.getByRole('button', { name: 'Cancelar' })
      const remove = confirm.getByRole('button', { name: 'Eliminar' })
      await expect(cancel).toBeFocused()
      const [cancelBox, removeBox] = [
        await cancel.boundingBox(),
        await remove.boundingBox(),
      ]
      expect(cancelBox!.y).toBe(removeBox!.y)
      expect(cancelBox!.x).toBeLessThan(removeBox!.x)
      await expectScreenshot(page, `delete-purchase-${themeName}.png`)

      await cancel.click()
      await expect(form.getByPlaceholder('0,00')).toHaveValue('30')
      expect(deleted).toBe(false)

      await form.getByRole('button', { name: 'Eliminar compra' }).click()
      await remove.click()
      await expect(confirm).toBeHidden()
      await expect(stackRecord(page, ITEM_MANTEQUILLA.name)).toHaveCount(0)
      await expect(
        page.getByRole('button', { name: 'Corregir la compra' }),
      ).toHaveCount(0)
      await expect(page.locator('.list-header__title')).toBeFocused()
    })
  })
}

test('past purchases open with no connection', async ({ page }) => {
  await installClosedTrip(page)
  await gotoList(page)
  await expect(stackRecord(page, ITEM_MANTEQUILLA.name)).toBeVisible()

  await page.route('http://localhost:8000/lists/**', (route) => route.abort())
  await page.reload()

  await expect(page.getByText('Sin conexión — solo lectura')).toBeVisible()
  await expect(page.locator('.list-header__title')).toContainText(
    SEED_LISTS[0].name,
  )
  await expect(page.getByText(ITEM_CAFE.name)).toBeVisible()
  await expect(stackRecord(page, ITEM_MANTEQUILLA.name)).toBeVisible()
  await expect(page.locator('.trip-card')).toContainText('Mercadona')
})
