import type { PriceHistoryEntry } from '../types'

let lines = 0

export function bought(
  day: string | null,
  amount: number | null,
  over: Partial<PriceHistoryEntry> = {},
): PriceHistoryEntry {
  return {
    item_id: `line-${++lines}`,
    name: 'Leche entera',
    brand: null,
    own: true,
    amount,
    price_per: null,
    store: 'Ahorramas',
    purchased_at: day && `${day}T12:00:00Z`,
    quantity: null,
    is_sin_precio: amount === null,
    reduced: false,
    price_before: null,
    pack: null,
    ...over,
  }
}

export const litre = (content: number, count = 1) => ({
  count,
  content,
  unit: 'l' as const,
})
