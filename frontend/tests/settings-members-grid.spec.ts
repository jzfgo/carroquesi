import type { Locator, Page } from '@playwright/test'
import { expect, hidePrimingCard, SEED_LISTS, test } from './fixtures'

const LIST_ID = SEED_LISTS[0].id
const GUTTER = 20
const GROUP_GAP = 24
const BUTTON_GAP = 8
const HIT_MIN = 44
const HIT_TAP = 48
const AVATAR = 36
const AVATAR_GAP = 12
const INLINE_PAD = 8

async function boxOf(locator: Locator) {
  const b = await locator.first().boundingBox()
  expect(b).not.toBeNull()
  return b ?? { x: 0, y: 0, width: 0, height: 0 }
}

const right = (b: { x: number; width: number }) => b.x + b.width
const bottom = (b: { y: number; height: number }) => b.y + b.height
const centerY = (b: { y: number; height: number }) => b.y + b.height / 2

async function openSettings(page: Page, width: number) {
  await page.route('**/account/api-key', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ key: 'cqs_test_key_1234', created: false }),
    }),
  )
  await page.setViewportSize({ width, height: 1400 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajustes' }).click()
  const sheet = page.locator('.settings-sheet')
  await expect(sheet.locator('.settings-sheet__signout')).toBeVisible()
  return sheet
}

async function openSettingsAsIphone(page: Page, width: number) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
      configurable: true,
    })
  })
  const sheet = await openSettings(page, width)
  await expect(sheet.getByRole('button', { name: 'Copiar' })).toBeVisible()
  return sheet
}

async function openSettingsWithNotificationsDenied(page: Page, width: number) {
  await page.addInitScript({
    content:
      "Object.defineProperty(navigator, 'userAgent', " +
      "{ value: 'Mozilla/5.0 (X11; Linux x86_64)', configurable: true });" +
      "if (typeof Notification === 'undefined') " +
      "globalThis.Notification = { permission: 'denied' }; " +
      "else Object.defineProperty(Notification, 'permission', " +
      "{ get: () => 'denied', configurable: true })",
  })
  return openSettings(page, width)
}

async function openMembersSheet(page: Page, width: number) {
  await hidePrimingCard(page)
  await page.setViewportSize({ width, height: 1400 })
  await page.goto(`/lists/${LIST_ID}`)
  await page.getByRole('button', { name: 'Abrir menú' }).click()
  await page.getByRole('button', { name: /Miembros/i }).click()
  return page.locator('.list-members-sheet')
}

async function openMembers(page: Page, width: number) {
  const sheet = await openMembersSheet(page, width)
  await expect(
    sheet.locator('.list-members-sheet__member-row').first(),
  ).toBeVisible()
  return sheet
}

test.use({ reducedMotion: 'reduce' })

for (const width of [360, 412]) {
  test(`settings sits on the grid at ${width}px`, async ({ page }) => {
    const sheet = await openSettingsAsIphone(page, width)
    const edge = width - GUTTER

    const avatar = await boxOf(sheet.locator('.settings-sheet__avatar'))
    const who = await boxOf(sheet.locator('.settings-sheet__who'))
    expect(avatar.x).toBeCloseTo(GUTTER, 0)
    expect(centerY(who)).toBeCloseTo(centerY(avatar), 0)

    const segment = await boxOf(sheet.locator('.settings-sheet__segment'))
    expect(segment.x).toBeCloseTo(GUTTER, 0)
    expect(right(segment)).toBeCloseTo(edge, 0)

    for (const title of await sheet
      .locator('.settings-sheet__row-title')
      .all()) {
      expect((await boxOf(title)).x).toBeCloseTo(GUTTER, 0)
    }
    for (const sw of await sheet.locator('.settings-sheet__switch').all()) {
      expect(right(await boxOf(sw))).toBeCloseTo(edge, 0)
    }
    for (const ch of await sheet.locator('.settings-sheet__chevron').all()) {
      expect(right(await boxOf(ch))).toBeCloseTo(edge, 0)
    }

    const copyBtn = await boxOf(sheet.getByRole('button', { name: 'Copiar' }))
    const regenBtn = await boxOf(
      sheet.getByRole('button', { name: 'Regenerar' }),
    )
    expect(copyBtn.height).toBeGreaterThanOrEqual(HIT_MIN)
    expect(regenBtn.height).toBeGreaterThanOrEqual(HIT_MIN)
    expect(regenBtn.x).toBeGreaterThanOrEqual(right(copyBtn))
    expect(right(regenBtn) - INLINE_PAD).toBeCloseTo(edge, 0)

    const signout = await boxOf(sheet.locator('.settings-sheet__signout'))
    expect(signout.x + INLINE_PAD).toBeCloseTo(GUTTER, 0)
    expect(signout.height).toBeGreaterThanOrEqual(HIT_MIN)
    const version = await boxOf(sheet.locator('.settings-sheet__version'))
    expect(right(version)).toBeCloseTo(edge, 0)
    expect(centerY(signout)).toBeCloseTo(centerY(version), 0)

    const eyebrows = sheet.locator('.settings-sheet__eyebrow')
    expect((await boxOf(eyebrows.nth(0))).y - bottom(avatar)).toBeCloseTo(
      GROUP_GAP,
      0,
    )
    expect((await boxOf(eyebrows.nth(1))).y - bottom(segment)).toBeCloseTo(
      GROUP_GAP,
      0,
    )
    const blocks = sheet.locator('.settings-sheet__block')
    const blockCount = await blocks.count()
    for (let i = 2; i < blockCount; i++) {
      const prevRow = await boxOf(
        blocks
          .nth(i - 1)
          .locator('.settings-sheet__row')
          .last(),
      )
      const nextEyebrow = await boxOf(
        blocks.nth(i).locator('.settings-sheet__eyebrow'),
      )
      expect(nextEyebrow.y - bottom(prevRow)).toBeCloseTo(GROUP_GAP, 0)
    }

    await sheet.getByRole('button', { name: 'Regenerar' }).click()
    await expect(sheet.locator('.settings-sheet__confirm')).toBeVisible()
    const cTitle = await boxOf(sheet.locator('.settings-sheet__confirm-title'))
    const cWarn = await boxOf(sheet.locator('.settings-sheet__confirm-warning'))
    const cConfirm = await boxOf(sheet.locator('.settings-sheet__confirm-btn'))
    const cCancel = await boxOf(sheet.locator('.settings-sheet__cancel-btn'))
    for (const b of [cTitle, cWarn, cConfirm, cCancel]) {
      expect(b.x).toBeCloseTo(GUTTER, 0)
      expect(right(b)).toBeCloseTo(edge, 0)
    }
    expect(cWarn.y - bottom(cTitle)).toBeCloseTo(BUTTON_GAP, 0)
    expect(cConfirm.y - bottom(cWarn)).toBeCloseTo(GROUP_GAP, 0)
    expect(cConfirm.height).toBeCloseTo(HIT_TAP, 0)
    expect(cCancel.y - bottom(cConfirm)).toBeCloseTo(BUTTON_GAP, 0)
    expect(cCancel.height).toBeCloseTo(HIT_MIN, 0)
  })

  test(`members sits on the grid at ${width}px`, async ({ page }) => {
    const sheet = await openMembers(page, width)
    const edge = width - GUTTER

    expect(
      (await boxOf(sheet.locator('.list-members-sheet__title'))).x,
    ).toBeCloseTo(GUTTER, 0)
    expect(
      right(await boxOf(sheet.locator('.list-members-sheet__count'))),
    ).toBeCloseTo(edge, 0)

    for (const av of await sheet.locator('.list-members-sheet__avatar').all()) {
      expect((await boxOf(av)).x).toBeCloseTo(GUTTER, 0)
    }
    for (const name of await sheet
      .locator('.list-members-sheet__member-name')
      .all()) {
      expect((await boxOf(name)).x).toBeCloseTo(GUTTER + AVATAR + AVATAR_GAP, 0)
    }

    const removeBtn = await boxOf(
      sheet.locator('.list-members-sheet__remove-btn'),
    )
    expect(removeBtn.width).toBeGreaterThanOrEqual(HIT_MIN)
    expect(removeBtn.height).toBeGreaterThanOrEqual(HIT_MIN)
    expect(right(removeBtn) - INLINE_PAD).toBeCloseTo(edge, 0)

    const lastRow = await boxOf(
      sheet.locator('.list-members-sheet__member-row').last(),
    )
    const inviteBtn = await boxOf(
      sheet.locator('.list-members-sheet__invite-btn'),
    )
    expect(inviteBtn.x).toBeCloseTo(GUTTER, 0)
    expect(right(inviteBtn)).toBeCloseTo(edge, 0)
    expect(inviteBtn.height).toBeCloseTo(HIT_TAP, 0)
    expect(inviteBtn.y - bottom(lastRow)).toBeCloseTo(GROUP_GAP, 0)

    const capacity = await boxOf(sheet.locator('.list-members-sheet__capacity'))
    const leaveBtn = await boxOf(
      sheet.locator('.list-members-sheet__leave-btn'),
    )
    expect(leaveBtn.x).toBeCloseTo(GUTTER, 0)
    expect(right(leaveBtn)).toBeCloseTo(edge, 0)
    expect(leaveBtn.height).toBeCloseTo(HIT_MIN, 0)
    expect(leaveBtn.y - bottom(capacity)).toBeCloseTo(GROUP_GAP, 0)

    await sheet.locator('.list-members-sheet__remove-btn').first().click()
    await expect(sheet.locator('.list-members-sheet__confirm')).toBeVisible()
    const rTitle = await boxOf(
      sheet.locator('.list-members-sheet__confirm-title'),
    )
    const rConfirm = await boxOf(
      sheet.locator('.list-members-sheet__confirm-btn'),
    )
    const rCancel = await boxOf(
      sheet.locator('.list-members-sheet__cancel-btn'),
    )
    for (const b of [rTitle, rConfirm, rCancel]) {
      expect(b.x).toBeCloseTo(GUTTER, 0)
      expect(right(b)).toBeCloseTo(edge, 0)
    }
    expect(rConfirm.y - bottom(rTitle)).toBeCloseTo(GROUP_GAP, 0)
    expect(rConfirm.height).toBeCloseTo(HIT_TAP, 0)
    expect(rCancel.y - bottom(rConfirm)).toBeCloseTo(BUTTON_GAP, 0)
    expect(rCancel.height).toBeCloseTo(HIT_MIN, 0)

    await page.keyboard.press('Escape')
    await sheet.locator('.list-members-sheet__leave-btn').click()
    await expect(sheet.locator('.list-members-sheet__transfer')).toBeVisible()
    const tTitle = await boxOf(
      sheet.locator('.list-members-sheet__confirm-title'),
    )
    const tHint = await boxOf(
      sheet.locator('.list-members-sheet__transfer-hint'),
    )
    const tAvatar = await boxOf(sheet.locator('.list-members-sheet__avatar'))
    expect(tTitle.x).toBeCloseTo(GUTTER, 0)
    expect(tHint.x).toBeCloseTo(GUTTER, 0)
    expect(tHint.y - bottom(tTitle)).toBeCloseTo(BUTTON_GAP, 0)
    expect(tAvatar.x).toBeCloseTo(GUTTER, 0)
  })

  test(`settings blocked notifications sit on the grid at ${width}px`, async ({
    page,
  }) => {
    const sheet = await openSettingsWithNotificationsDenied(page, width)
    const edge = width - GUTTER

    const how = await boxOf(sheet.getByRole('button', { name: 'Cómo' }))
    expect(how.height).toBeGreaterThanOrEqual(HIT_MIN)
    expect(right(how) - INLINE_PAD).toBeCloseTo(edge, 0)
  })

  test(`members invite fallback sits on the grid at ${width}px`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('denied')) },
        configurable: true,
      })
    })
    await page.route(`**/lists/${LIST_ID}/invites`, (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ id: 'invite-token-1' }),
      }),
    )
    const sheet = await openMembers(page, width)
    const edge = width - GUTTER

    await sheet.locator('.list-members-sheet__invite-btn').click()
    const input = sheet.locator('.list-members-sheet__fallback-input')
    await expect(input).toBeVisible()
    await expect(input).toHaveCSS('font-size', '16px')

    const lastRow = await boxOf(
      sheet.locator('.list-members-sheet__member-row').last(),
    )
    const box = await boxOf(input)
    expect(box.x).toBeCloseTo(GUTTER, 0)
    expect(right(box)).toBeCloseTo(edge, 0)
    expect(box.height).toBeGreaterThanOrEqual(HIT_MIN)
    expect(box.y - bottom(lastRow)).toBeCloseTo(GROUP_GAP, 0)
  })

  test(`members load error sits on the grid at ${width}px`, async ({
    page,
  }) => {
    await page.route(`**/lists/${LIST_ID}/members`, (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ status: 500, body: '{}' })
        : route.fallback(),
    )
    const sheet = await openMembersSheet(page, width)
    const edge = width - GUTTER

    const error = sheet.locator('.list-members-sheet__error')
    await expect(error).toBeVisible()
    const message = await boxOf(error.locator('span'))
    const retry = await boxOf(sheet.getByRole('button', { name: 'Reintentar' }))
    expect(message.x).toBeGreaterThanOrEqual(GUTTER)
    expect(right(message)).toBeLessThanOrEqual(edge)
    expect(retry.height).toBeGreaterThanOrEqual(HIT_MIN)
    expect(retry.y - bottom(message)).toBeCloseTo(12, 0)
  })
}
