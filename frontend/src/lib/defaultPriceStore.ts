import type { ListItem } from '../types'

export function defaultPriceStore(item: ListItem): string | null {
  return item.price_store ?? item.purchase_store ?? item.stores[0] ?? null
}
