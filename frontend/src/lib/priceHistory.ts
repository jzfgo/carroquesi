import type { PriceHistoryEntry } from '../types'
import { foldText } from './foldText'
import { type PriceBasis, tripDateInput, unitPrice } from './itemCost'
import { formatPack, hasSize } from './packFormat'
import { compareServerInstants } from './serverInstant'
import { storeKey } from './storeKey'

export type HistoryView = 'store' | 'brand'

export interface Purchase {
  entry: PriceHistoryEntry
  day: string | null
  value: number | null
  format: string | null
}

export interface PurchaseGroup {
  key: string
  name: string | null
  purchases: Purchase[]
  latest: Purchase | null
}

const SERIES_COLORS = 8
const WEIGHED = 'A peso'

export function foldKey(text: string | null): string {
  return foldText((text ?? '').trim().replace(/\s+/g, ' '))
}

function newestFirst(a: PriceHistoryEntry, b: PriceHistoryEntry): number {
  if (!a.purchased_at && !b.purchased_at) return 0
  if (!a.purchased_at) return 1
  if (!b.purchased_at) return -1
  return compareServerInstants(b.purchased_at, a.purchased_at)
}

function countBy<T>(items: T[], keyOf: (item: T) => string | null) {
  const counts = new Map<string, number>()
  for (const item of items) {
    const key = keyOf(item)
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

function mostCounted(counts: Map<string, number>): string[] {
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key)
}

function formatOf(entry: PriceHistoryEntry): string | null {
  if (entry.price_per === 'KILOGRAM') return WEIGHED
  if (!entry.pack || !hasSize(entry.pack)) return null
  return formatPack({ ...entry.pack, container: null })
}

export function readPurchases(entries: PriceHistoryEntry[]): {
  basis: PriceBasis
  purchases: Purchase[]
} {
  const read = [...entries].sort(newestFirst).map((entry) => ({
    entry,
    unit:
      entry.amount === null
        ? null
        : unitPrice(entry.amount, entry.quantity, entry.price_per, entry.pack),
  }))
  const basis = (mostCounted(countBy(read, (r) => r.unit?.basis ?? null))[0] ??
    'unit') as PriceBasis
  return {
    basis,
    purchases: read.map(({ entry, unit }) => ({
      entry,
      day: entry.purchased_at ? tripDateInput(entry.purchased_at) : null,
      value: unit?.basis === basis ? unit.value : null,
      format: formatOf(entry),
    })),
  }
}

export function groupKey(purchase: Purchase, view: HistoryView): string {
  const { store, brand } = purchase.entry
  return view === 'store' ? (store ? storeKey(store) : '') : foldKey(brand)
}

export function groupPurchases(
  purchases: Purchase[],
  view: HistoryView,
  displayStore: (raw: string) => string,
): PurchaseGroup[] {
  const groups = new Map<string, PurchaseGroup>()
  for (const purchase of purchases) {
    const key = groupKey(purchase, view)
    let group = groups.get(key)
    if (!group) {
      const { store, brand } = purchase.entry
      const name =
        view === 'store' ? (store ? displayStore(store) : null) : brand
      group = { key, name: key ? name : null, purchases: [], latest: null }
      groups.set(key, group)
    }
    group.purchases.push(purchase)
    if (!group.latest && purchase.entry.amount !== null) group.latest = purchase
  }
  return [...groups.values()]
}

export function brandOrder(purchases: Purchase[]): string[] {
  return mostCounted(countBy(purchases, (p) => groupKey(p, 'brand')))
}

export function seriesColor(order: string[], key: string): string {
  const rank = order.indexOf(key)
  return key && rank >= 0 && rank < SERIES_COLORS
    ? `var(--chart-${rank + 1})`
    : 'var(--ink-2)'
}

export function formatCounts(
  purchases: Purchase[],
): { name: string; count: number }[] {
  const counts = countBy(purchases, (p) => p.format)
  return mostCounted(counts).map((name) => ({ name, count: counts.get(name)! }))
}

const FORMAT_LABEL_MAX = 18

export function formatLabel(all: string[], chosen: ReadonlySet<string>) {
  const names = all.filter((name) => chosen.has(name))
  if (names.length === 0) return 'Todos'
  const joined = names.join(', ')
  return names.length > 1 &&
    (names.length > 2 || joined.length > FORMAT_LABEL_MAX)
    ? `${names.length} formatos`
    : joined
}
