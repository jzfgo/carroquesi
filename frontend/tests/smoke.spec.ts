import type { Locator, Page } from '@playwright/test'
import {
  awaitPrimingCard,
  expect,
  expectScreenshot,
  isVisualProject,
  SEED_ITEMS,
  SEED_LISTS,
  serveItems,
  serveReceiptConsent,
  test,
} from './fixtures'

async function assertDashboardLoaded(page: Page) {
  await page.goto('/')
  await expect(page.getByLabel(SEED_LISTS[0].name)).toBeVisible()
  await expect(page.getByLabel(SEED_LISTS[1].name)).toBeVisible()
}

async function assertListScreenLoaded(page: Page) {
  await page.goto(`/lists/${SEED_LISTS[0].id}`)
  const items = SEED_ITEMS[SEED_LISTS[0].id]
  await expect(page.getByText(items[0].name)).toBeVisible()
  await expect(page.getByText(items[1].name)).toBeVisible()
  await awaitPrimingCard(page)
}

async function addItemManzanas(page: Page) {
  await page.goto(`/lists/${SEED_LISTS[0].id}`)
  const input = page.getByLabel('Añadir producto')
  await input.fill('Manzanas')
  await input.press('Enter')
  await expect(page.getByText('Manzanas')).toBeVisible()
  await awaitPrimingCard(page)
}

const THEMES = [
  { name: 'light', colorScheme: 'light' as const },
  { name: 'dark', colorScheme: 'dark' as const },
]

for (const { name: themeName, colorScheme } of THEMES) {
  test.describe(`${themeName} mode`, () => {
    test.use({ colorScheme })

    test('dashboard shows all lists', async ({ page }) => {
      await assertDashboardLoaded(page)
      await expectScreenshot(page, `dashboard-${themeName}.png`)
    })

    test('list screen shows items', async ({ page }) => {
      await assertListScreenLoaded(page)
      await expect(page.locator('#root')).not.toHaveCSS('text-align', 'center')
      const sheet = await page
        .getByRole('region', { name: 'Por comprar' })
        .boundingBox()
      const root = await page.locator('#root').boundingBox()
      expect(sheet).not.toBeNull()
      expect(root).not.toBeNull()
      expect(sheet?.x).toBe(root?.x)
      expect(sheet?.width).toBe(root?.width)
      if (isVisualProject()) {
        await expect(page.locator('.push-priming')).not.toHaveCSS(
          'background-color',
          'rgba(0, 0, 0, 0)',
        )
      }
      await expectScreenshot(page, `list-screen-${themeName}.png`)
    })

    test('adding an item appears immediately', async ({ page }) => {
      await addItemManzanas(page)
      await expectScreenshot(page, `add-item-${themeName}.png`)
    })

    test('avatar opens the settings sheet', async ({ page }) => {
      await assertDashboardLoaded(page)
      await page.getByRole('button', { name: 'Ajustes' }).click()
      await expect(page.getByRole('dialog', { name: 'Ajustes' })).toBeVisible()
      await expect(page.getByText('Salir de la cuenta')).toBeVisible()
      const segment = page.locator(
        '.settings-sheet__segment-btn[aria-checked="true"]',
      )
      if (themeName === 'dark') {
        await expect(segment).toHaveCSS('box-shadow', 'none')
      } else {
        await expect(segment).not.toHaveCSS('box-shadow', 'none')
      }
      await expectScreenshot(page, `settings-sheet-${themeName}.png`)
    })

    test('settings open the about view', async ({ page }) => {
      await assertDashboardLoaded(page)
      await page.getByRole('button', { name: 'Ajustes' }).click()
      await page.getByRole('button', { name: 'Acerca de' }).click()
      await expect(
        page.getByRole('link', { name: 'Open Food Facts' }),
      ).toBeVisible()
      await page
        .locator('.about__version')
        .evaluate((el) => (el.textContent = 'v0.0.0'))
      await expectScreenshot(page, `about-${themeName}.png`)
    })

    test('the first scan attempt asks for consent', async ({ page }) => {
      await serveReceiptConsent(page, null)

      await assertListScreenLoaded(page)
      await page.getByRole('button', { name: /abrir menú/i }).click()
      await page.getByRole('button', { name: 'Escanear ticket' }).click()
      await expect(
        page.getByRole('button', { name: 'Activar escaneo' }),
      ).toBeVisible()
      await expectScreenshot(page, `receipt-consent-${themeName}.png`)
    })
  })
}

test('the clear button is centred in the round end of the input bar', async ({
  page,
}) => {
  await assertListScreenLoaded(page)
  const input = page.getByLabel('Añadir producto')
  await input.fill('D')
  const clear = page.getByRole('button', { name: 'Borrar', exact: true })
  const button = await clear.boundingBox()
  const row = await page.locator('.smart-input__row').boundingBox()
  if (!button || !row) throw new Error('the input bar has no box')

  const right = row.x + row.width - (button.x + button.width)
  const top = button.y - row.y
  const bottom = row.y + row.height - (button.y + button.height)
  expect(right).toBeCloseTo(top, 0)
  expect(right).toBeCloseTo(bottom, 0)
  expect(button.width).toBeGreaterThanOrEqual(44)
  expect(button.height).toBeGreaterThanOrEqual(44)
  await expect(clear).toHaveCSS('background-clip', 'content-box')
  await expect(clear).toHaveCSS('padding', '8px')

  await clear.click()
  await expect(input).toHaveValue('')
  await expect(input).toBeFocused()
})

const LIGHT_GROUND = 'rgb(239, 239, 240)'
const LIGHT_PAPER = 'rgb(249, 249, 250)'
const LIGHT_SURFACE = 'rgb(255, 255, 255)'
const DARK_PAPER = 'rgb(24, 24, 25)'
const DARK_SURFACE = 'rgb(32, 32, 33)'

function paintedBackground(locator: Locator) {
  return locator.evaluate((el) => {
    const doc = el.ownerDocument
    const ctx = doc.createElement('canvas').getContext('2d')
    if (!ctx) throw new Error('no 2d canvas')
    ctx.fillStyle = doc.defaultView!.getComputedStyle(el).backgroundColor
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    return `rgb(${r}, ${g}, ${b})`
  })
}

test.describe('appearance override', () => {
  test.use({ colorScheme: 'dark' })

  test('picking Claro overrides OS dark and survives a reload', async ({
    page,
  }) => {
    await assertDashboardLoaded(page)
    await page.getByRole('button', { name: 'Ajustes' }).click()
    await expect(page.getByRole('dialog', { name: 'Ajustes' })).toBeVisible()
    await page.getByRole('radio', { name: 'Claro' }).click()

    const html = page.locator('html')
    await expect(html).toHaveClass(/theme-light/)
    await expect.poll(() => paintedBackground(html)).toBe(LIGHT_GROUND)

    await page.reload()
    await expect(page.getByLabel(SEED_LISTS[0].name)).toBeVisible()
    await expect(html).toHaveClass(/theme-light/)
    await expect.poll(() => paintedBackground(html)).toBe(LIGHT_GROUND)
  })
})

const PAPER_AND_SURFACE = {
  light: { paper: LIGHT_PAPER, surface: LIGHT_SURFACE },
  dark: { paper: DARK_PAPER, surface: DARK_SURFACE },
} as const

for (const [scheme, { paper, surface }] of Object.entries(PAPER_AND_SURFACE)) {
  test.describe(`paper and surface (${scheme})`, () => {
    test.use({ colorScheme: scheme as 'light' | 'dark' })

    test('a ticket is paper and a sheet is surface', async ({ page }) => {
      await assertListScreenLoaded(page)
      await expect
        .poll(() => paintedBackground(page.locator('.paper--pending')))
        .toBe(paper)

      await assertDashboardLoaded(page)
      await page.getByRole('button', { name: 'Ajustes' }).click()
      const sheet = page.locator('.modal-sheet')
      await expect(sheet).toBeVisible()
      await expect.poll(() => paintedBackground(sheet)).toBe(surface)
    })
  })
}

test('the home header is separated by space, not a line', async ({ page }) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Tus listas' }),
  ).toBeVisible()
  await expect(page.locator('.dashboard-screen__header')).toHaveCSS(
    'border-bottom-style',
    'none',
  )
})

test('home rows show the emoji, the name and the last activity, nothing more', async ({
  page,
}) => {
  await page.goto('/')
  const rows = page.locator('.list-card')
  await expect(rows).toHaveCount(SEED_LISTS.length)

  await expect(page.locator('.list-card__emoji').first()).toHaveCSS(
    'font-size',
    '28px',
  )
  await expect(page.locator('.list-card__date')).toHaveCount(SEED_LISTS.length)
  await expect(page.getByRole('button', { name: 'Opciones' })).toHaveCount(0)

  for (const row of await rows.all()) {
    expect((await row.boundingBox())?.height).toBe(52)
    await expect(row).toHaveCSS('border-top-style', 'none')
  }
})

const GUTTER = 16
const HIT_MIN = 44
const HIT_TAP = 48

async function boxOf(page: Page, selector: string) {
  const b = await page.locator(selector).first().boundingBox()
  expect(b).not.toBeNull()
  return b ?? { x: 0, y: 0, width: 0, height: 0 }
}

const midY = (b: { y: number; height: number }) => b.y + b.height / 2

for (const width of [360, 412]) {
  test(`the home sits on the grid at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await assertDashboardLoaded(page)
    const right = width - GUTTER

    const title = await boxOf(page, '.dashboard-screen__title')
    const avatar = await boxOf(page, '.dashboard-screen__avatar')
    const emoji = await boxOf(page, '.list-card__emoji')
    const name = await boxOf(page, '.list-card__name')
    const date = await boxOf(page, '.list-card__date')
    const fab = await boxOf(page, '.create-list-fab')

    expect(title.x).toBeCloseTo(GUTTER, 0)
    expect(emoji.x).toBeCloseTo(GUTTER, 0)
    expect(avatar.x + avatar.width).toBeCloseTo(right, 0)
    expect(date.x + date.width).toBeCloseTo(right, 0)
    expect(fab.x + fab.width).toBeCloseTo(right, 0)
    expect(Math.abs(midY(avatar) - midY(title))).toBeLessThanOrEqual(0.5)
    expect(Math.abs(midY(name) - midY(emoji))).toBeLessThanOrEqual(0.5)
    expect(Math.abs(midY(date) - midY(emoji))).toBeLessThanOrEqual(0.5)

    const half = HIT_MIN / 2 - 1
    await page.mouse.click(
      avatar.x + avatar.width / 2 - half,
      midY(avatar) + half,
    )
    await expect(page.getByRole('dialog', { name: 'Ajustes' })).toBeVisible()
  })

  test(`the first-list call to action spans the gutters at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.route(/\/lists$/, (route) =>
      route.fulfill({ contentType: 'application/json', body: '[]' }),
    )
    await page.goto('/')
    const cta = page.getByRole('button', { name: 'Crear la primera lista' })
    await expect(cta).toBeVisible()
    const box = await cta.boundingBox()
    expect(box).not.toBeNull()
    expect(box!.x).toBeCloseTo(GUTTER, 0)
    expect(box!.x + box!.width).toBeCloseTo(width - GUTTER, 0)
  })
}

test('the home retry button meets the touch floor', async ({ page }) => {
  await page.route(/\/lists$/, (route) => route.fulfill({ status: 500 }))
  await page.goto('/')
  const retry = page.getByRole('button', { name: 'Reintentar' })
  await expect(retry).toBeVisible()
  expect((await retry.boundingBox())?.height).toBeGreaterThanOrEqual(HIT_TAP)
})

test('the list screen parts its header, title and store groups by space', async ({
  page,
}) => {
  await assertListScreenLoaded(page)
  await expect(page.locator('.list-header')).toHaveCSS(
    'border-bottom-style',
    'none',
  )
  await expect(page.locator('.paper__title').first()).toHaveCSS(
    'border-bottom-style',
    'none',
  )
  await expect(page.locator('.item-list__store-label').first()).toHaveCSS(
    'border-bottom-style',
    'none',
  )
})

test('list header buttons meet the touch floor without overlapping', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await assertListScreenLoaded(page)

  const back = await boxOf(page, '.list-header__back')
  const search = await boxOf(page, '.list-header__action')
  const menu = await boxOf(page, '.list-header__menu')
  const title = await boxOf(page, '.list-header__title')
  const actions = await boxOf(page, '.list-header__actions')
  const half = HIT_MIN / 2 - 1

  expect(back.width).toBeGreaterThanOrEqual(HIT_MIN)
  expect(back.height).toBeGreaterThanOrEqual(HIT_MIN)

  const backColumnEnd = back.x + back.width / 2 + search.width / 2
  const gapAfterBack = title.x - backColumnEnd
  const gapBeforeActions = actions.x - (title.x + title.width)
  expect(Math.abs(gapAfterBack - gapBeforeActions)).toBeLessThanOrEqual(1)
  await expect(page.locator('.list-header__title')).toHaveCSS(
    'text-align',
    'center',
  )

  const midActions = (search.x + search.width + menu.x) / 2
  await page.mouse.click(
    search.x + search.width / 2 - half,
    midY(search) + half,
  )
  await expect(page.getByRole('search')).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar búsqueda' }).click()
  await expect(page.getByRole('search')).toBeHidden()

  await page.mouse.click(midActions - 1, midY(search))
  await expect(page.getByRole('search')).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar búsqueda' }).click()
  await expect(page.getByRole('search')).toBeHidden()

  await page.mouse.click(menu.x + menu.width / 2 + half, midY(menu) + half)
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()

  await page.mouse.click(midActions + 1, midY(menu))
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()

  await page.mouse.click(back.x + back.width / 2 - half, midY(back) + half)
  await expect(page).toHaveURL(/\/$/)
})

test('opening a list again paints the stored copy and asks only for the changes', async ({
  page,
}) => {
  const list = SEED_LISTS[0]
  const sinces: (string | null)[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname === `/lists/${list.id}/changes`)
      sinces.push(url.searchParams.get('since'))
  })
  await assertListScreenLoaded(page)
  expect(sinces).toEqual([null])

  await page.route(/\/changes(\?|$)/, (route) => route.abort())
  await expect
    .poll(async () => {
      sinces.length = 0
      await assertListScreenLoaded(page)
      return sinces[0]
    })
    .toBe('cursor-0')
})

test('an empty list centres the lone menu button on its touch area', async ({
  page,
}) => {
  const list = SEED_LISTS[0]
  await serveItems(page, list.id, () => [])
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(`/lists/${list.id}`)
  await expect(page.getByText('la hoja está en blanco')).toBeVisible()
  await expect(page.locator('.list-header__action')).toHaveCount(0)

  const menu = await boxOf(page, '.list-header__menu')
  const half = HIT_MIN / 2 - 1

  for (const dx of [-half, half]) {
    await page.mouse.click(menu.x + menu.width / 2 + dx, midY(menu) - half)
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  }
})

test('settings rows carry no rules', async ({ page }) => {
  await assertDashboardLoaded(page)
  await page.getByRole('button', { name: 'Ajustes' }).click()
  const rows = page.locator('.settings-sheet__row')
  await expect(rows.first()).toBeVisible()
  for (const row of await rows.all()) {
    await expect(row).toHaveCSS('border-top-style', 'none')
  }
})

test('declares Spanish on both documents it serves', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'es')

  const manifest = await page.request.get('/manifest.webmanifest')
  expect(manifest.ok()).toBe(true)
  expect((await manifest.json()).lang).toBe('es')
})

test('the manifest leaves the Android navigation bar to the system theme', async ({
  page,
}) => {
  const manifest = await page.request.get('/manifest.webmanifest')
  expect(manifest.ok()).toBe(true)
  expect(await manifest.json()).not.toHaveProperty('theme_color')
})

test('the viewport meta lets the keyboard resize the page', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
    'content',
    /(^|,)\s*interactive-widget=resizes-content\s*(,|$)/,
  )
})

test('«Nueva lista» floats bottom-right over the home list', async ({
  page,
}) => {
  await assertDashboardLoaded(page)
  const fab = page.getByRole('button', { name: 'Nueva lista' })
  await expect(fab).toHaveCSS('position', 'fixed')
  await expect(fab).toHaveCSS('height', '48px')
  await expect(fab).not.toHaveCSS('box-shadow', 'none')

  const box = await fab.boundingBox()
  const viewport = page.viewportSize()
  expect(box && viewport).toBeTruthy()
  expect(viewport!.width - (box!.x + box!.width)).toBeCloseTo(GUTTER, 0)
  expect(viewport!.height - (box!.y + box!.height)).toBeCloseTo(20, 0)

  await expect(page.locator('.dashboard-screen__header')).toHaveCSS(
    'position',
    'sticky',
  )

  await fab.click()
  await expect(page.getByRole('dialog', { name: 'Nueva lista' })).toBeVisible()
})

test('searching takes the whole list header on the grid and returns focus on close', async ({
  page,
}) => {
  await assertListScreenLoaded(page)
  const searchBtn = page.getByRole('button', { name: 'Buscar en la lista' })
  await searchBtn.click()

  await expect(
    page.getByRole('button', { name: 'Volver a las listas' }),
  ).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Abrir menú' })).toHaveCount(0)

  const header = page.locator('.list-header')
  const pill = page.locator('.search-pill')
  const filterBar = page.locator('.filter-bar')
  const itemList = page.locator('.item-list')
  await expect(pill).toBeVisible()
  await Promise.all(
    [pill, filterBar, itemList].map((loc) =>
      loc.evaluate((el) =>
        Promise.all(
          el
            .getAnimations()
            .map((a: { finished: Promise<unknown> }) => a.finished),
        ),
      ),
    ),
  )

  const headerBox = await header.boundingBox()
  const pillBox = await pill.boundingBox()
  const filterBox = await filterBar.boundingBox()
  expect(headerBox && pillBox && filterBox).toBeTruthy()
  expect(pillBox!.x - headerBox!.x).toBeCloseTo(GUTTER, 0)
  expect(
    headerBox!.x + headerBox!.width - (pillBox!.x + pillBox!.width),
  ).toBeCloseTo(GUTTER, 0)
  expect(pillBox!.y - headerBox!.y).toBeCloseTo(
    headerBox!.y + headerBox!.height - (pillBox!.y + pillBox!.height),
    0,
  )
  expect(filterBox!.height).toBeCloseTo(0, 0)
  await expect(itemList).toHaveCSS('padding-top', '0px')

  await page.keyboard.press('Escape')
  await expect(pill).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Volver a las listas' }),
  ).toBeVisible()
  await expect(searchBtn).toBeFocused()

  await searchBtn.click()
  await page.getByRole('button', { name: 'Cerrar búsqueda' }).click()
  await expect(pill).toHaveCount(0)
  await expect(searchBtn).toBeFocused()
})

test('reordering home lists by touch hold-and-drag persists across reload', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'Mobile Chrome',
    'CDP touch gesture test runs on Mobile Chrome',
  )
  await assertDashboardLoaded(page)

  const rows = page.locator('.list-card')
  const firstBox = await rows.nth(0).boundingBox()
  const secondBox = await rows.nth(1).boundingBox()
  expect(firstBox && secondBox).toBeTruthy()

  const startX = Math.round(firstBox!.x + firstBox!.width / 2)
  const startY = Math.round(firstBox!.y + firstBox!.height / 2)
  const endY = Math.round(secondBox!.y + secondBox!.height / 2 + 12)

  const client = await page.context().newCDPSession(page)
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: startX, y: startY }],
  })
  await expect(rows.nth(0)).toHaveClass(/list-card--dragging/)

  const steps = 6
  for (let i = 1; i <= steps; i++) {
    const y = Math.round(startY + ((endY - startY) * i) / steps)
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: startX, y }],
    })
  }
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  })

  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('.list-card__name')).toHaveText([
    SEED_LISTS[1].name,
    SEED_LISTS[0].name,
  ])

  await page.reload()
  await expect(page.locator('.list-card__name')).toHaveText([
    SEED_LISTS[1].name,
    SEED_LISTS[0].name,
  ])
})

test('immediate vertical touch swipe on home lists scrolls without reordering', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'Mobile Chrome',
    'CDP touch gesture test runs on Mobile Chrome',
  )
  const manyLists = Array.from({ length: 20 }, (_, i) => ({
    ...SEED_LISTS[0],
    id: `seed-list-many-${i}`,
    name: `Lista ${i + 1}`,
    is_default: i === 0,
  }))
  await page.route(/\/lists$/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(manyLists),
    }),
  )
  await page.goto('/')
  const rows = page.locator('.list-card')
  await expect(rows).toHaveCount(20)

  const box = await rows.nth(2).boundingBox()
  expect(box).toBeTruthy()
  const x = Math.round(box!.x + box!.width / 2)
  const startY = Math.round(box!.y + box!.height / 2 + 200)

  const client = await page.context().newCDPSession(page)
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y: startY }],
  })
  for (let i = 1; i <= 8; i++) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: startY - i * 35 }],
    })
  }
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  })

  await expect
    .poll(() => page.evaluate<number>('window.scrollY'))
    .toBeGreaterThan(0)
  await expect(page.locator('.list-card__name').first()).toHaveText('Lista 1')
})

test('reordering home lists by mouse drag persists across reload', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Desktop mouse drag test')
  await assertDashboardLoaded(page)

  const rows = page.locator('.list-card')
  const firstBox = await rows.nth(0).boundingBox()
  const secondBox = await rows.nth(1).boundingBox()
  expect(firstBox && secondBox).toBeTruthy()

  const startX = firstBox!.x + firstBox!.width / 2
  const startY = firstBox!.y + firstBox!.height / 2
  const endY = secondBox!.y + secondBox!.height / 2 + 12

  await page.mouse.move(startX, startY)
  await page.mouse.down()
  await page.mouse.move(startX, endY, { steps: 10 })
  await page.mouse.up()

  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('.list-card__name')).toHaveText([
    SEED_LISTS[1].name,
    SEED_LISTS[0].name,
  ])

  await page.reload()
  await expect(page.locator('.list-card__name')).toHaveText([
    SEED_LISTS[1].name,
    SEED_LISTS[0].name,
  ])
})
