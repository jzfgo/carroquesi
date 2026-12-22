import { test as base, expect, type Page, type Route } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import chains from '../src/lib/chains.generated.json' with { type: 'json' }
import type {
  ApiList,
  BackendMember,
  ChainRead,
  ListItem,
  ListStoreEntry,
  ListUpdatedAt,
  NewPurchasedItem,
  PriceEntry,
  PriceHistoryResponse,
  PriceType,
  PurchasePage,
  ReceiptFileUrlResult,
  ReceiptPriceApplyResult,
  ReceiptScanResult,
  ReceiptScanSummary,
  ReceiptUploadUrlResult,
  UserMe,
} from '../src/types'
import data from './fixtures.json' with { type: 'json' }

const BACKEND = 'http://localhost:8000'
export const GEMINI_ENDPOINT_PATTERN =
  'https://firebasevertexai.googleapis.com/**'

const ALICE: UserMe = {
  ...data.ALICE,
  receipt_consent: data.ALICE.receipt_consent as UserMe['receipt_consent'],
  classify_consent: data.ALICE.classify_consent as UserMe['classify_consent'],
}
export const SEED_LISTS: ApiList[] = data.SEED_LISTS
export const SEED_ITEMS: Record<string, ListItem[]> = data.SEED_ITEMS
const SEED_CHAINS: ChainRead[] = chains

const SEED_MEMBERS: Record<string, BackendMember[]> = data.SEED_MEMBERS

const SEED_STORES: Record<string, ListStoreEntry[]> = data.SEED_STORES

const SEED_CREATED_LIST: ApiList = data.SEED_CREATED_LIST
const SEED_CREATED_ITEM: ListItem = data.SEED_CREATED_ITEM
const SEED_IMPULSE_ITEM: ListItem = data.SEED_IMPULSE_ITEM
const SEED_PRICE_ENTRY: PriceEntry = data.SEED_PRICE_ENTRY
const SEED_PRICE_HISTORY: PriceHistoryResponse = data.SEED_PRICE_HISTORY
const SEED_RECEIPT_APPLY_RESULT: ReceiptPriceApplyResult =
  data.SEED_RECEIPT_APPLY_RESULT
const SEED_UPDATED_AT: ListUpdatedAt = data.SEED_UPDATED_AT

export const SEED_TRIPS: PurchasePage = data.SEED_TRIPS
const SEED_RECEIPT_SCANS: ReceiptScanSummary[] = data.SEED_RECEIPT_SCANS
const SEED_FILE_URL_RESULT: ReceiptFileUrlResult = data.SEED_FILE_URL_RESULT
const SEED_UPLOAD_URL_RESULT: ReceiptUploadUrlResult =
  data.SEED_UPLOAD_URL_RESULT

const RECEIPT_FILE_BYTES = readFileSync(
  path.join(import.meta.dirname, 'receipt-file.png'),
)

const narrowPriceType = <T extends { price_type: string }>(line: T) => ({
  ...line,
  price_type: line.price_type as PriceType,
})

export const SEED_RECEIPT_RESULT: ReceiptScanResult = {
  ...data.SEED_RECEIPT_RESULT,
  matched: data.SEED_RECEIPT_RESULT.matched.map(narrowPriceType),
  unmatched: data.SEED_RECEIPT_RESULT.unmatched.map(narrowPriceType),
}

async function installApiMocks(page: Page): Promise<void> {
  const createdItems: Record<string, ListItem[]> = {}

  await page.route(`${BACKEND}/**`, async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()

    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      })

    if (path.startsWith('/__gcs__/')) {
      if (method === 'PUT') return route.fulfill({ status: 200, body: '' })
      if (method === 'GET')
        return route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: RECEIPT_FILE_BYTES,
        })
    }

    if (method === 'POST' && path === '/auth/sync') return json(ALICE)
    if (method === 'GET' && path === '/users/me') return json(ALICE)

    if (method === 'GET' && path === '/chains') return json(SEED_CHAINS)

    if (method === 'PUT' && path === '/users/me/receipt-consent') {
      const body = (req.postDataJSON() ?? {}) as { consent?: string }
      return json({ ...ALICE, receipt_consent: body.consent ?? null })
    }

    if (method === 'POST' && path === '/account/api-key')
      return json({ key: null, created: false })

    if (path === '/lists') {
      if (method === 'GET') return json(SEED_LISTS)
      if (method === 'POST') {
        const body = (req.postDataJSON() ?? {}) as Record<string, unknown>
        const now = new Date().toISOString()
        return json({
          ...SEED_CREATED_LIST,
          ...body,
          id: `new-list-${Date.now()}`,
          created_at: now,
          updated_at: now,
        })
      }
    }

    if (method === 'GET' && path === '/suggestions') return json([])

    const listMatch = path.match(/^\/lists\/([^/]+)(\/.*)?$/)
    if (listMatch) {
      const listId = listMatch[1]
      const sub = listMatch[2] ?? ''
      const list = SEED_LISTS.find((l) => l.id === listId)

      if (sub === '') {
        if (method === 'GET')
          return list ? json(list) : json({ detail: 'Not found' }, 404)
        if (method === 'PATCH') {
          const patch = (req.postDataJSON() ?? {}) as Partial<ApiList>
          return list
            ? json({
                ...list,
                ...patch,
                updated_at: new Date().toISOString(),
              })
            : json({ detail: 'Not found' }, 404)
        }
        if (method === 'DELETE') return route.fulfill({ status: 204 })
      }

      if (sub === '/updated-at' && method === 'GET') {
        return json({
          ...SEED_UPDATED_AT,
          updated_at: list?.updated_at ?? new Date().toISOString(),
        })
      }

      if (sub === '/items') {
        if (method === 'GET')
          return json([
            ...(SEED_ITEMS[listId] ?? []),
            ...(createdItems[listId] ?? []),
          ])
        if (method === 'POST') {
          const body = (req.postDataJSON() ?? {}) as Partial<ListItem>
          const now = new Date().toISOString()
          return json({
            ...SEED_CREATED_ITEM,
            id: `new-item-${Date.now()}`,
            list_id: listId,
            created_at: now,
            updated_at: now,
            ...body,
            stores: body.stores ?? [],
          })
        }
      }

      if (sub === '/members') {
        if (method === 'GET') return json(SEED_MEMBERS[listId] ?? [])
      }

      if (sub === '/purchases' && method === 'GET') {
        return json({ purchases: [], total: 0 })
      }

      if (sub === '/purchases/manual' && method === 'POST') {
        const body = (req.postDataJSON() ?? {}) as {
          date?: string
          store?: string | null
          total?: number | null
        }
        return json({
          id: 'manual-purchase-1',
          list_id: listId,
          opened_at: `${body.date}T00:00:00`,
          tears_off_at: `${body.date}T23:59:59`,
          closed_at: `${body.date}T23:59:59`,
          store: body.store ?? null,
          total: body.total ?? null,
        })
      }

      const scansMatch = sub.match(/^\/purchases\/([^/]+)\/receipt-scans$/)
      if (scansMatch && method === 'GET')
        return json(
          scansMatch[1] === 'trip-con-ticket' ? SEED_RECEIPT_SCANS : [],
        )

      if (/^\/receipts\/[^/]+\/upload-url$/.test(sub) && method === 'POST')
        return json(SEED_UPLOAD_URL_RESULT)

      if (/^\/receipts\/[^/]+\/file-url$/.test(sub) && method === 'GET')
        return json(SEED_FILE_URL_RESULT)

      if (/^\/receipts\/[^/]+\/thumb-url$/.test(sub) && method === 'GET')
        return json({ url: SEED_FILE_URL_RESULT.url })

      if (sub === '/stores') {
        if (method === 'GET') return json(SEED_STORES[listId] ?? [])
      }

      if (sub === '/due-suggestions') return json([])

      if (sub === '/seen' && method === 'POST')
        return route.fulfill({ status: 204, body: '' })

      if (sub === '/receipt' && method === 'POST') {
        const body = (req.postDataJSON() ?? {}) as {
          receipt_date?: string | null
        }
        return json({
          ...SEED_RECEIPT_RESULT,
          receipt_date: body.receipt_date ?? SEED_RECEIPT_RESULT.receipt_date,
        })
      }

      if (sub === '/receipt-prices' && method === 'POST') {
        const body = (req.postDataJSON() ?? {}) as {
          patches?: unknown[]
          new_items?: NewPurchasedItem[]
        }
        const now = new Date().toISOString()
        const created = (body.new_items ?? []).map((n, idx) => ({
          ...SEED_IMPULSE_ITEM,
          id: `created-item-${idx}-${now}`,
          list_id: listId,
          name: n.name,
          quantity: null,
          purchased_quantity: n.quantity ?? null,
          brand: n.brand ?? null,
          stores: n.store ? [n.store] : [],
          ean: n.ean ?? null,
          price: n.price,
          price_per: n.price_per ?? null,
          price_store: n.store ?? null,
          created_at: now,
          updated_at: now,
        }))
        createdItems[listId] = [...(createdItems[listId] ?? []), ...created]
        return json({
          ...SEED_RECEIPT_APPLY_RESULT,
          items_updated: body.patches?.length ?? 0,
          items_created: created.length,
        })
      }

      const itemMatch = sub.match(/^\/items\/([^/]+)$/)
      if (itemMatch) {
        const itemId = itemMatch[1]
        const items = SEED_ITEMS[listId] ?? []
        const item = items.find((i) => i.id === itemId)
        if (method === 'PATCH') {
          const patch = (req.postDataJSON() ?? {}) as Partial<ListItem>
          return item
            ? json({
                ...item,
                ...patch,
                updated_at: new Date().toISOString(),
              })
            : json({ detail: 'Not found' }, 404)
        }
        if (method === 'DELETE') return route.fulfill({ status: 204 })
      }

      const priceMatch = sub.match(/^\/items\/([^/]+)\/prices$/)
      if (priceMatch) {
        const itemId = priceMatch[1]
        const items = SEED_ITEMS[listId] ?? []
        const item = items.find((i) => i.id === itemId)
        if (!item) return json({ detail: 'Not found' }, 404)

        if (method === 'GET') {
          const entries =
            item.price != null
              ? [
                  {
                    ...SEED_PRICE_ENTRY,
                    name: item.name,
                    brand: item.brand,
                    own: true,
                    amount: item.price,
                    price_per: item.price_per,
                    store: item.price_store,
                    purchased_at: item.purchased_at,
                    quantity: item.quantity,
                  },
                ]
              : []
          return json({ ...SEED_PRICE_HISTORY, entries })
        }

        const body = (req.postDataJSON() ?? {}) as {
          amount: number
          price_per: string | null
          store: string | null
        }
        if (method === 'POST') {
          if (item.price != null)
            return json(
              { detail: 'Item already has a price; use PATCH to update it' },
              409,
            )
          return json({ ...SEED_PRICE_ENTRY, ...body }, 201)
        }
        if (method === 'PATCH') {
          if (item.price == null)
            return json(
              { detail: 'Item has no price yet; use POST to set it' },
              404,
            )
          return json({ ...SEED_PRICE_ENTRY, ...body })
        }
        if (method === 'DELETE') {
          if (item.price == null)
            return json({ detail: 'Item has no price to delete' }, 404)
          return route.fulfill({ status: 204 })
        }
      }
    }

    console.warn(`[mock] Unhandled ${method} ${url.pathname}${url.search}`)
    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ detail: `Not mocked: ${method} ${url.pathname}` }),
    })
  })
}

export { expect }

const UNDENY_HEADLESS_NOTIFICATIONS =
  "if (typeof Notification !== 'undefined') " +
  "Object.defineProperty(Notification, 'permission', " +
  "{ get: () => 'default', configurable: true })"

export const test = base.extend<object>({
  page: async ({ page }, provide) => {
    await page.addInitScript({ content: UNDENY_HEADLESS_NOTIFICATIONS })
    await installApiMocks(page)
    await provide(page)
  },
})

const VISUAL_PROJECTS = new Set(['chromium', 'Mobile Chrome'])

export async function expectScreenshot(
  page: Page,
  name: string,
): Promise<void> {
  const projectName = test.info().project.name
  if (!VISUAL_PROJECTS.has(projectName)) return
  await expect(page).toHaveScreenshot(name, { fullPage: true })
}

export async function awaitPrimingCard(page: Page): Promise<void> {
  if (!VISUAL_PROJECTS.has(test.info().project.name)) return
  await expect(page.locator('.push-priming')).toBeVisible()
}

export function isVisualProject(): boolean {
  return VISUAL_PROJECTS.has(test.info().project.name)
}

export async function hidePrimingCard(page: Page): Promise<void> {
  await page.addInitScript(() =>
    localStorage.setItem('push-priming-dismissed', '1'),
  )
}

export async function serveReceiptConsent(
  page: Page,
  consent: UserMe['receipt_consent'],
): Promise<void> {
  const user = JSON.stringify({ ...ALICE, receipt_consent: consent })
  const fulfillUser = (route: Route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: user })
  await page.route('**/auth/sync', fulfillUser)
  await page.route('**/users/me', fulfillUser)
}

export interface GeminiParsedLine {
  name: string
  price_type: 'UNIT' | 'KILOGRAM' | 'MULTI'
  unit_price: number
  quantity: number | null
  line_total: number
}

export async function mockGeminiReceiptParse(
  page: Page,
  parsed: {
    store: string | null
    receipt_date: string | null
    receipt_total: number | null
    lines: GeminiParsedLine[]
  },
): Promise<void> {
  await page.route(GEMINI_ENDPOINT_PATTERN, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: JSON.stringify(parsed) }],
            },
            finishReason: 'STOP',
            index: 0,
          },
        ],
      }),
    })
  })
}
