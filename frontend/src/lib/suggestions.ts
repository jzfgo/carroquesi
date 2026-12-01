import type { ListItem } from '../types'
import { foldText } from './foldText'
import { storeKey } from './storeKey'

export function clientSideSuggestions(
  items: ListItem[],
  field: 'brand' | 'stores',
  partial: string,
  exclude: string[] = [],
): string[] {
  const matches =
    field === 'stores'
      ? (val: string) => storeKey(val).startsWith(storeKey(partial))
      : (val: string) => foldText(val).startsWith(foldText(partial))
  const dedupeKey = field === 'stores' ? storeKey : (val: string) => val
  const seen = new Set(exclude.map(dedupeKey))
  const results: string[] = []
  for (const item of items) {
    const vals: (string | null)[] =
      field === 'stores' ? item.stores : [item[field]]
    for (const val of vals) {
      if (val && matches(val) && !seen.has(dedupeKey(val))) {
        seen.add(dedupeKey(val))
        results.push(val)
      }
    }
  }
  return results.slice(0, 5)
}

export function formatFrequency(days: number): string {
  if (days < 2) return 'cada día'
  if (days < 7) return `cada ${Math.round(days)} días`
  if (days < 14) return 'cada semana'
  if (days < 28) return `cada ${Math.round(days / 7)} semanas`
  if (days < 60) return 'cada mes'
  return `cada ${Math.round(days / 30)} meses`
}

export function formatRecency(days: number): string {
  if (days < 2) return 'hace 1 día'
  if (days < 14) return `hace ${Math.round(days)} días`
  if (days < 60) return `hace ${Math.round(days / 7)} semanas`
  return `hace ${Math.round(days / 30)} meses`
}

export function formatLastPurchase(days: number): string {
  if (days < 2) return 'la última hace un día'
  if (days < 14) return `la última hace ${Math.round(days)} días`
  if (days < 28) return `la última hace ${Math.round(days / 7)} semanas`
  if (days < 60) return 'la última hace un mes'
  return `la última hace ${Math.round(days / 30)} meses`
}
