import type { Locator, Page } from '@playwright/test'
import path from 'node:path'
import {
  expect,
  hidePrimingCard,
  mockReceiptScan,
  SEED_ITEMS,
  SEED_LISTS,
  SEED_RECEIPT_RESULT,
  test,
} from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const [LECHE, CAFE] = SEED_ITEMS[LIST_ID]
const PEEK = 28
const RECEIPT_IMAGE = path.join(
  import.meta.dirname,
  '../public/transparent.png',
)
const FOUR_MEMBERS = ['alice', 'bob', 'carol', 'dave'].map((name) => ({
  id: `member-${name}`,
  user_id: `seed-user-${name}`,
  list_id: LIST_ID,
  display_name: name,
  photo_url: null,
  created_at: '2026-06-01T00:00:00Z',
}))

const row = (page: Page, name: string) =>
  page.locator('.item-card').filter({ hasText: name })

const markPurchased = (page: Page, name: string) =>
  row(page, name)
    .getByRole('checkbox', { name: 'Marcar como comprado' })
    .click()

async function openList(page: Page, height: number) {
  await hidePrimingCard(page)
  await page.setViewportSize({ width: 360, height })
  await page.goto(`/lists/${LIST_ID}`)
  await expect(row(page, CAFE.name)).toBeVisible()
}

async function openFicha(page: Page) {
  await row(page, CAFE.name).locator('.item-card__body').click()
  const sheet = page.locator('.item-ficha-sheet')
  await expect(sheet).toBeVisible()
  return sheet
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

async function expectFixedFooter(sheet: Locator, cta: Locator) {
  const body = sheet.locator('.modal-sheet__body')
  await expect(body).toHaveCount(1)
  for (const end of ['top', 'bottom']) {
    await body.evaluate((el, to) => {
      el.scrollTop = to === 'top' ? 0 : el.scrollHeight
    }, end)
    await expect(cta).toBeInViewport({ ratio: 1 })
  }
  const last = body.locator(':scope > :last-child')
  const lastBox = await last.boundingBox()
  const ctaBox = await cta.boundingBox()
  expect(lastBox!.y + lastBox!.height).toBeLessThanOrEqual(ctaBox!.y)
  const top = await sheet.evaluate((el) => el.getBoundingClientRect().top)
  expect(top).toBeGreaterThanOrEqual(PEEK - 1)
}

const overflows = (sheet: Locator) =>
  sheet
    .locator('.modal-sheet__body')
    .evaluate((el) => el.scrollHeight > el.clientHeight + 1)

async function expectWholeOption(option: Locator) {
  await expect(option).toBeInViewport({ ratio: 1 })
  expect(
    await option.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [r.top + 2, r.bottom - 2].every((y) =>
        el.contains(el.ownerDocument.elementFromPoint(r.left + r.width / 2, y)),
      )
    }),
  ).toBe(true)
}

test.use({ reducedMotion: 'reduce' })

for (const height of [640, 400]) {
  test(`the ficha keeps «Guardar» in sight at ${height}px`, async ({
    page,
  }) => {
    await openList(page, height)
    const sheet = await openFicha(page)
    await sheet.getByRole('button', { name: /Marca/ }).first().click()
    await sheet.getByRole('textbox', { name: 'Marca' }).fill('Otra marca')
    await sheet.getByRole('button', { name: 'Hecho' }).click()
    const save = sheet.getByRole('button', { name: 'Guardar' })
    await expect(save).toBeVisible()
    if (height === 400) expect(await overflows(sheet)).toBe(true)
    await expectFixedFooter(sheet, save)
  })

  test(`the close's line editor keeps «Hecho» in sight at ${height}px`, async ({
    page,
  }) => {
    await openList(page, height)
    await markPurchased(page, CAFE.name)
    await page.locator('.talon__seal').click()
    const sheet = page.locator('.close-sheet')
    await sheet.locator('.close-row__name').click()
    await sheet.getByRole('button', { name: /Añadir formato/ }).click()
    expect(await overflows(sheet)).toBe(true)
    await expectFixedFooter(sheet, sheet.getByRole('button', { name: 'Hecho' }))
  })

  test(`the illegible receipt keeps its buttons in sight at ${height}px`, async ({
    page,
  }) => {
    await openList(page, height)
    await mockReceiptScan(page, {
      ...SEED_RECEIPT_RESULT,
      matched: [],
      unmatched: [],
    })
    await uploadReceipt(page)
    const sheet = page.locator('.modal-sheet.rill')
    await expect(sheet).toBeVisible()
    await expectFixedFooter(
      sheet,
      sheet.getByRole('button', { name: 'Repetir la foto' }),
    )
    await expect(
      sheet.getByRole('button', { name: 'Descartar' }),
    ).toBeInViewport({ ratio: 1 })
  })

  test(`the members keep «Salir de esta lista» under the invite at ${height}px`, async ({
    page,
  }) => {
    await page.route(`**/lists/${LIST_ID}/members`, (route) =>
      route.fulfill({ json: FOUR_MEMBERS }),
    )
    await openList(page, height)
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    await page
      .locator('.list-action-sheet')
      .getByRole('button', { name: /Miembros/ })
      .click()
    const sheet = page.locator('.list-members-sheet')
    const invite = sheet.getByRole('button', {
      name: 'Copiar enlace de invitación',
    })
    const leave = sheet.getByRole('button', { name: 'Salir de esta lista' })
    await expect(leave).toBeVisible()
    if (height === 400) expect(await overflows(sheet)).toBe(true)
    await expectFixedFooter(sheet, invite)
    await expectFixedFooter(sheet, leave)
    const inviteBox = await invite.boundingBox()
    const leaveBox = await leave.boundingBox()
    expect(inviteBox!.y + inviteBox!.height).toBeLessThanOrEqual(leaveBox!.y)
  })

  test(`every container suggestion can be reached at ${height}px`, async ({
    page,
  }) => {
    await openList(page, height)
    const sheet = await openFicha(page)
    await sheet
      .getByRole('button', { name: /Formato/ })
      .first()
      .click()
    const field = sheet.getByRole('textbox', { name: 'Envase', exact: true })
    await field.click()
    const list = sheet.getByRole('listbox', { name: 'Sugerencias de envase' })
    const options = list.getByRole('option')
    await expect(options).toHaveCount(5)
    await expect(list).toHaveCSS('overflow-y', 'auto')
    if (height === 640) await expectWholeOption(options.first())
    for (const option of await options.all()) {
      await option.scrollIntoViewIfNeeded()
      await expectWholeOption(option)
    }
    const name = await options.last().textContent()
    await options.last().click()
    await expect(field).toHaveValue(name!)
    await expect(list).toBeHidden()
  })
}

test('a sheet rests on the keyboard and keeps its top on screen', async ({
  page,
}) => {
  await openList(page, 640)
  const sheet = await openFicha(page)
  await sheet.evaluate((el) =>
    el.style.setProperty('--keyboard-inset', '300px'),
  )
  await expect(sheet).toHaveCSS('bottom', '300px')
  const box = await sheet.boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(PEEK - 1)
  expect(box!.y + box!.height).toBeCloseTo(340, 0)
})

test('the suggestions fit in the receipt line, and Escape closes only them', async ({
  page,
}) => {
  await openList(page, 640)
  await markPurchased(page, LECHE.name)
  await uploadReceipt(page)
  const review = page.locator('.modal-sheet.rss')
  await review.locator('.rss-ocr', { hasText: 'PAN INTEGRAL' }).click()
  await review.getByRole('button', { name: /Añadir formato/ }).click()
  await review.getByRole('textbox', { name: 'Envase', exact: true }).click()
  await expectWholeOption(review.getByRole('option').first())
  await page.keyboard.press('Escape')
  await expect(review.getByRole('option')).toHaveCount(0)
  await expect(
    review.getByRole('textbox', { name: 'Envase', exact: true }),
  ).toBeVisible()
})

test('tapping outside closes the suggestions, never the sheet', async ({
  page,
}) => {
  await openList(page, 640)
  const sheet = await openFicha(page)
  await sheet
    .getByRole('button', { name: /Formato/ })
    .first()
    .click()
  const field = sheet.getByRole('textbox', { name: 'Envase', exact: true })
  const list = sheet.getByRole('listbox', { name: 'Sugerencias de envase' })
  await field.fill('bo')
  await expect(list).toBeVisible()
  const listBox = await list.boundingBox()
  const anchorBox = await sheet.locator('.pack-field__anchor').boundingBox()
  expect(anchorBox!.y - listBox!.y - listBox!.height).toBeCloseTo(4, 0)

  await page.mouse.click(180, 10)
  await expect(list).toBeHidden()
  await expect(field).toHaveValue('bo')

  await field.click()
  await expect(list).toBeVisible()
  await sheet.getByText('Formato', { exact: false }).first().click()
  await expect(list).toBeHidden()
  await expect(field).toHaveValue('bo')

  await page.mouse.click(180, 10)
  await expect(field).toBeHidden()
})
