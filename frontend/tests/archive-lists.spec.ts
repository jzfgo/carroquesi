import type { Page } from '@playwright/test'
import {
  expect,
  expectScreenshot,
  hidePrimingCard,
  SEED_LISTS,
  test,
} from './fixtures'

const [compra, fiesta] = SEED_LISTS

test.use({ reducedMotion: 'reduce' })

test.beforeEach(async ({ page }) => {
  await hidePrimingCard(page)
})

const homeRow = (page: Page, name: string) =>
  page.locator('.list-card', { hasText: name })

async function archiveFromOptions(page: Page, name: string) {
  await homeRow(page, name).click()
  await page.getByRole('button', { name: 'Abrir menú' }).click()
  await page.getByRole('button', { name: /^Archivar lista/ }).click()
  await expect(page.getByRole('alert')).toContainText('Lista archivada')
}

test('archives a list and undoes it, default mark included', async ({
  page,
}) => {
  await page.goto('/')
  await archiveFromOptions(page, compra.name)
  await expect(page).toHaveURL('/')
  await expect(homeRow(page, compra.name)).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Archivadas, 1' }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(
    page.getByRole('button', {
      name: new RegExp(`^${compra.name}, lista predeterminada`),
    }),
  ).toBeVisible()
  await expect(page.getByText('Archivadas')).toHaveCount(0)
})

test('unarchives from «Archivadas» and lands home after the last one', async ({
  page,
}) => {
  await page.goto('/')
  await archiveFromOptions(page, compra.name)
  await archiveFromOptions(page, fiesta.name)
  await expect(page.getByText('No tienes listas activas')).toBeVisible()

  await page.getByRole('button', { name: 'Archivadas, 2' }).click()
  const restore = page.getByRole('button', { name: /^Desarchivar/ })
  await expect(restore.first()).toHaveAccessibleName(
    `Desarchivar ${fiesta.name}`,
  )
  const box = (await restore.first().boundingBox())!
  expect(box.width).toBeGreaterThanOrEqual(44)
  expect(box.height).toBeGreaterThanOrEqual(44)

  await restore.first().click()
  await expect(page.getByRole('alert')).toContainText('Lista desarchivada')
  await expect(restore).toHaveCount(1)
  await restore.click()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('alert')).toContainText('Lista desarchivada')
  await expect(homeRow(page, compra.name)).toBeVisible()
  await expect(homeRow(page, fiesta.name)).toBeVisible()
})

test('an archived list opens, and unarchiving there stays on it', async ({
  page,
}) => {
  await page.goto('/')
  await archiveFromOptions(page, fiesta.name)
  await page.getByRole('button', { name: 'Archivadas, 1' }).click()
  await page.getByRole('button', { name: fiesta.name, exact: true }).click()
  await page.getByRole('button', { name: 'Abrir menú' }).click()
  await expect(page.getByText('Lista predeterminada')).toHaveCount(0)
  await page.getByRole('button', { name: /^Desarchivar lista/ }).click()
  await expect(page.getByRole('alert')).toContainText('Lista desarchivada')
  await expect(page).toHaveURL(`/lists/${fiesta.id}`)
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`archive screens match in ${colorScheme}`, async ({ page }) => {
    const archived = (at: string) => ({ archived_at: at, is_default: false })
    let lists = [compra, { ...fiesta, ...archived('2026-06-24T10:00:00Z') }]
    await page.route(/:8000\/lists$/, (route) => route.fulfill({ json: lists }))
    await page.emulateMedia({ colorScheme })

    await page.goto('/')
    await expect(homeRow(page, 'Archivadas')).toBeVisible()
    await expectScreenshot(page, `archive-home-${colorScheme}.png`)

    lists = lists.map((list, i) => ({
      ...list,
      ...archived(`2026-06-2${5 - i}T10:00:00Z`),
    }))
    await page.goto('/')
    await expect(page.getByText('No tienes listas activas')).toBeVisible()
    await expectScreenshot(page, `archive-none-active-${colorScheme}.png`)

    await homeRow(page, 'Archivadas').click()
    await expect(
      page.getByRole('button', { name: `Desarchivar ${compra.name}` }),
    ).toBeVisible()
    await expectScreenshot(page, `archive-screen-${colorScheme}.png`)

    await page.route(new RegExp(`:8000/lists/${fiesta.id}$`), (route) =>
      route.fulfill({ json: lists[1] }),
    )
    await page.getByRole('button', { name: fiesta.name, exact: true }).click()
    await page.getByRole('button', { name: 'Abrir menú' }).click()
    await expect(
      page.getByRole('button', { name: /^Desarchivar lista/ }),
    ).toBeVisible()
    await expectScreenshot(page, `archive-options-${colorScheme}.png`)
  })
}
