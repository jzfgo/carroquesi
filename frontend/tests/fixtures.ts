import { test as base, expect, type Page, type Route } from '@playwright/test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import chains from '../src/lib/chains.generated.json' with { type: 'json' }
import type {
  ApiList,
  BackendMember,
  ChainRead,
  ListChanges,
  ListItem,
  ListStoreEntry,
  NewPurchasedItem,
  PriceHistoryResponse,
  PriceType,
  PurchaseHeader,
  ReceiptFileUrlResult,
  ReceiptPriceApplyResult,
  ReceiptScanResult,
  UserMe,
} from '../src/types'
import data from './fixtures.json' with { type: 'json' }

const BACKEND = 'http://localhost:8000'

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
const SEED_PRICE_HISTORY: PriceHistoryResponse = data.SEED_PRICE_HISTORY
const SEED_RECEIPT_APPLY_RESULT: ReceiptPriceApplyResult =
  data.SEED_RECEIPT_APPLY_RESULT

export const SEED_TRIPS: PurchaseHeader[] = data.SEED_TRIPS
const SEED_FILE_URL_RESULT: ReceiptFileUrlResult = data.SEED_FILE_URL_RESULT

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

function wholeList(
  listId: string,
  items: ListItem[],
  cursor: string,
  purchases: PurchaseHeader[] = [],
): ListChanges {
  const list = SEED_LISTS.find((l) => l.id === listId)
  return {
    cursor,
    full: true,
    header: list
      ? {
          id: list.id,
          name: list.name,
          emoji: list.emoji,
          owner_id: list.owner_id,
        }
      : null,
    items,
    purchases,
    stores: SEED_STORES[listId] ?? [],
    members: SEED_MEMBERS[listId] ?? [],
    deleted: { items: [], purchases: [], members: [] },
  }
}

const nothingNew = (cursor: string): ListChanges => ({
  ...wholeList('', [], cursor),
  full: false,
})

export async function serveItems(
  page: Page,
  listId: string,
  items: () => ListItem[],
): Promise<void> {
  await page.route(new RegExp(`/lists/${listId}/changes(\\?|$)`), (route) =>
    route.fulfill({ json: wholeList(listId, items(), 'served-items') }),
  )
}

interface ServedTrips {
  listId: string
  purchases: PurchaseHeader[]
  lines: ListItem[]
}

const servedTrips = new WeakMap<Page, ServedTrips[]>()

export function serveTrips(
  page: Page,
  listId: string,
  purchases: PurchaseHeader[],
  lines: ListItem[] = [],
): void {
  const served = servedTrips.get(page) ?? []
  servedTrips.set(page, [...served, { listId, purchases, lines }])
}

export const linesOn = (purchase: PurchaseHeader, lines: ListItem[]) =>
  lines.map((line) => ({
    ...line,
    id: `${purchase.id}-${line.id}`,
    purchase_id: purchase.id,
    purchase_ends_at: purchase.closed_at ?? purchase.tears_off_at,
  }))

async function installApiMocks(page: Page): Promise<void> {
  const savedItems: Record<string, ListItem[]> = {}
  let writes = 0
  const itemsOf = (listId: string) =>
    savedItems[listId] ?? SEED_ITEMS[listId] ?? []
  const saveItems = (listId: string, items: ListItem[]) => {
    savedItems[listId] = items
    writes += 1
  }
  const listState: Record<string, Partial<ApiList>> = {}
  const withState = (list: ApiList) => ({ ...list, ...listState[list.id] })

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

    if (path.startsWith('/__gcs__/') && method === 'GET')
      return route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: RECEIPT_FILE_BYTES,
      })

    if (method === 'POST' && path === '/auth/sync') return json(ALICE)
    if (method === 'GET' && path === '/users/me') return json(ALICE)

    if (method === 'GET' && path === '/chains') return json(SEED_CHAINS)

    if (method === 'PUT' && path === '/users/me/receipt-consent') {
      const body = (req.postDataJSON() ?? {}) as { consent?: string }
      return json({ ...ALICE, receipt_consent: body.consent ?? null })
    }

    if (path === '/lists') {
      if (method === 'GET') return json(SEED_LISTS.map(withState))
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
          return list
            ? json(withState(list))
            : json({ detail: 'Not found' }, 404)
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

      if (sub === '/archive') {
        listState[listId] = {
          is_default: false,
          archived_at: method === 'PUT' ? new Date().toISOString() : null,
        }
        return route.fulfill({ status: 204 })
      }

      if (sub === '/default' && method === 'PUT') {
        for (const { id } of SEED_LISTS)
          listState[id] = { ...listState[id], is_default: id === listId }
        return route.fulfill({ status: 204 })
      }

      if (sub === '/changes' && method === 'GET') {
        const served = servedTrips.get(page) ?? []
        const trips = served.findLast((s) => s.listId === listId)
        const cursor = `cursor-${writes + served.length}`
        return json(
          url.searchParams.get('since') === cursor
            ? nothingNew(cursor)
            : wholeList(
                listId,
                [...itemsOf(listId), ...(trips?.lines ?? [])],
                cursor,
                trips?.purchases,
              ),
        )
      }

      if (sub === '/items' && method === 'POST') {
        const body = (req.postDataJSON() ?? {}) as Partial<ListItem>
        const now = new Date().toISOString()
        const created: ListItem = {
          ...SEED_CREATED_ITEM,
          id: `new-item-${Date.now()}`,
          list_id: listId,
          created_at: now,
          updated_at: now,
          ...body,
          stores: body.stores ?? [],
        }
        saveItems(listId, [...itemsOf(listId), created])
        return json(created)
      }

      if (sub === '/members') {
        if (method === 'GET') return json(SEED_MEMBERS[listId] ?? [])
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

      if (/^\/receipts\/[^/]+\/file-url$/.test(sub) && method === 'GET')
        return json(SEED_FILE_URL_RESULT)

      if (/^\/receipts\/[^/]+\/thumb-url$/.test(sub) && method === 'GET')
        return json({ url: SEED_FILE_URL_RESULT.url })

      if (sub === '/due-suggestions') return json([])

      if (sub === '/seen' && method === 'POST')
        return route.fulfill({ status: 204, body: '' })

      if (sub === '/receipt-scans' && method === 'POST')
        return json(SEED_RECEIPT_RESULT)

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
        saveItems(listId, [...itemsOf(listId), ...created])
        return json({
          ...SEED_RECEIPT_APPLY_RESULT,
          items_updated: body.patches?.length ?? 0,
          items_created: created.length,
        })
      }

      const itemMatch = sub.match(/^\/items\/([^/]+)$/)
      if (itemMatch) {
        const itemId = itemMatch[1]
        const items = itemsOf(listId)
        const item = items.find((i) => i.id === itemId)
        if (method === 'PATCH') {
          if (!item) return json({ detail: 'Not found' }, 404)
          const patch = (req.postDataJSON() ?? {}) as Partial<ListItem>
          const saved = {
            ...item,
            ...patch,
            updated_at: new Date().toISOString(),
          }
          saveItems(
            listId,
            items.map((i) => (i.id === itemId ? saved : i)),
          )
          return json(saved)
        }
        if (method === 'DELETE') {
          saveItems(
            listId,
            items.filter((i) => i.id !== itemId),
          )
          return route.fulfill({ status: 204 })
        }
      }

      const priceMatch = sub.match(/^\/items\/([^/]+)\/prices$/)
      if (priceMatch) {
        const itemId = priceMatch[1]
        const item = itemsOf(listId).find((i) => i.id === itemId)
        if (!item) return json({ detail: 'Not found' }, 404)

        if (method === 'GET') {
          const entries =
            item.price != null
              ? [
                  {
                    item_id: item.id,
                    is_sin_precio: false,
                    reduced: false,
                    price_before: item.price_before ?? null,
                    pack: item.pack ?? null,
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

export async function mockReceiptScan(
  page: Page,
  result: Partial<ReceiptScanResult>,
): Promise<void> {
  await page.route(/\/lists\/[^/]+\/receipt-scans$/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ ...SEED_RECEIPT_RESULT, ...result }),
    }),
  )
}
