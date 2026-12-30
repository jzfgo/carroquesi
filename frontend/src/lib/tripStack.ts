import type { ListItem, PurchaseHeader, PurchaseSummary } from '../types'
import { isTripOpen } from './isTripOpen'
import { linesTotal } from './itemCost'
import { compareServerInstants } from './serverInstant'

const stoppedAt = (trip: PurchaseHeader) => trip.closed_at ?? trip.tears_off_at

function byPurchase(a: ListItem, b: ListItem): number {
  return (
    compareServerInstants(a.purchased_at!, b.purchased_at!) ||
    compareServerInstants(a.created_at, b.created_at)
  )
}

function newestFirst(a: PurchaseHeader, b: PurchaseHeader): number {
  return (
    compareServerInstants(stoppedAt(b), stoppedAt(a)) || (a.id < b.id ? 1 : -1)
  )
}

export function tripsOf(
  purchases: PurchaseHeader[],
  items: ListItem[],
): PurchaseSummary[] {
  const linesByTrip = new Map<string, ListItem[]>()
  for (const item of items) {
    if (!item.purchase_id || !item.purchased_at) continue
    const lines = linesByTrip.get(item.purchase_id)
    if (lines) lines.push(item)
    else linesByTrip.set(item.purchase_id, [item])
  }
  return purchases
    .map((purchase) => {
      const lines = (linesByTrip.get(purchase.id) ?? []).sort(byPurchase)
      return {
        ...purchase,
        line_count: lines.length,
        items_total: linesTotal(lines),
        items: lines,
      }
    })
    .filter((trip) => trip.closed_at !== null || trip.line_count > 0)
    .sort(newestFirst)
}

export function isSettled(trip: PurchaseHeader): boolean {
  return trip.closed_at !== null || !isTripOpen(trip.tears_off_at)
}
