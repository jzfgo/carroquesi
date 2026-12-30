import type { ListItem } from '../types'
import { parseServerInstant } from './serverInstant'

const UNIT_ALIASES: Record<string, ContentUnit> = {
  g: 'g',
  gr: 'g',
  gramo: 'g',
  gramos: 'g',
  kg: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  ml: 'ml',
  cl: 'cl',
  dl: 'dl',
  l: 'l',
  litro: 'l',
  litros: 'l',
}

export type ContentUnit = 'g' | 'kg' | 'ml' | 'cl' | 'dl' | 'l'
export type PriceBasis = 'kg' | 'l' | 'ud' | 'unit'

const UNIT_TO_BASE: Record<ContentUnit, [number, 'kg' | 'l']> = {
  g: [0.001, 'kg'],
  kg: [1, 'kg'],
  ml: [0.001, 'l'],
  cl: [0.01, 'l'],
  dl: [0.1, 'l'],
  l: [1, 'l'],
}

export function readUnit(raw: string | null | undefined): ContentUnit | null {
  if (!raw) return null
  return UNIT_ALIASES[raw.replace(/\.$/, '').toLowerCase()] ?? null
}

const QTY_RE = /^([\d]+(?:[.,]\d+)?)\s*([a-zA-Z]+\.?)?/i

export function parseQuantityFactor(
  quantity: string | null,
  pricePer: string | null,
): number | null {
  const isPerKg = pricePer === 'KILOGRAM'

  if (!quantity) return isPerKg ? null : 1

  const m = quantity.trim().match(QTY_RE)
  if (!m) return isPerKg ? null : 1

  const value = parseFloat(m[1].replace(',', '.'))
  const unit = readUnit(m[2])
  const kgFactor = unit != null ? UNIT_TO_BASE[unit][0] : undefined

  if (isPerKg) {
    return kgFactor != null ? value * kgFactor : null
  }

  return kgFactor != null ? 1 : value
}

export function parseKgFactor(quantity: string | null): number | null {
  return parseQuantityFactor(quantity, 'KILOGRAM')
}

export interface PackFormat {
  count: number
  content?: number | null
  unit?: ContentUnit | null
  container?: string | null
}

function measure(
  quantity: string | null,
): { amount: number; basis: 'kg' | 'l' } | null {
  if (!quantity) return null
  const m = quantity.trim().match(QTY_RE)
  if (!m) return null
  const unit = readUnit(m[2])
  if (unit == null) return null
  const [factor, basis] = UNIT_TO_BASE[unit]
  return { amount: parseFloat(m[1].replace(',', '.')) * factor, basis }
}

export function unitPrice(
  price: number,
  quantity: string | null,
  pricePer: string | null,
  pack: PackFormat | null = null,
): { value: number; basis: PriceBasis } {
  if (pricePer === 'KILOGRAM') return { value: price, basis: 'kg' }
  const count = pack?.count || 1
  if (pack?.content && pack.unit) {
    const [factor, basis] = UNIT_TO_BASE[pack.unit]
    return { value: price / (count * pack.content * factor), basis }
  }
  if (count > 1) return { value: price / count, basis: 'ud' }
  const size = measure(quantity)
  if (size?.amount) return { value: price / size.amount, basis: size.basis }
  return { value: price, basis: 'unit' }
}

export function deriveUnit(quantity: string | null): {
  pricePer: 'KILOGRAM' | null
  suffix: string
} {
  const isWeight = !!quantity && parseKgFactor(quantity) !== null
  return {
    pricePer: isWeight ? 'KILOGRAM' : null,
    suffix: isWeight ? '/kg' : '/ud',
  }
}

export function isWeight(quantity: string | null): boolean {
  return measure(quantity)?.basis === 'kg'
}

export function lineAmount(
  price: number,
  pricePer: string | null,
  quantity: string | null,
): number | null {
  if (!quantity) return null
  if (pricePer === 'KILOGRAM' && !isWeight(quantity)) return null
  const factor = parseQuantityFactor(quantity, pricePer)
  return factor === null ? null : price * factor
}

function countedAmount(item: ListItem): number | null {
  if (item.price == null) return null
  const quantity =
    item.purchased && item.purchased_quantity != null
      ? item.purchased_quantity
      : item.quantity
  const factor = parseQuantityFactor(quantity, item.price_per)
  return factor === null ? null : item.price * factor
}

function roundHalfToEvenCent(amount: number): number {
  const isHalfAboveEvenCent = (amount * 8) % 4 === 1
  return Number((isHalfAboveEvenCent ? amount - 0.001 : amount).toFixed(2))
}

export function linesTotal(lines: ListItem[]): number | null {
  const amounts = lines.map(countedAmount).filter((amount) => amount !== null)
  if (amounts.length === 0) return null
  return roundHalfToEvenCent(amounts.reduce((sum, amount) => sum + amount, 0))
}

export interface CostSummary {
  total: number
  partial: boolean
}

export function computeCostSummary(items: ListItem[]): CostSummary | null {
  let total = 0
  let partial = false
  for (const item of items) {
    const amount = countedAmount(item)
    if (amount === null) partial = true
    else total += amount
  }
  return total === 0 ? null : { total, partial }
}

export function tripDateLabel(openedAt: string, proto: boolean): string {
  const d = parseServerInstant(openedAt)
  const now = new Date()
  const sameYearMonth =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
  if (sameYearMonth && d.getDate() === now.getDate()) return 'hoy'
  if (proto && sameYearMonth) {
    const weekday = d.toLocaleDateString('es', { weekday: 'long' })
    const day = d.toLocaleDateString('es', { day: 'numeric' })
    return `${weekday} ${day}`
  }
  return d.toLocaleDateString('es', {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  })
}

export function tripDayLabel(openedAt: string): string {
  const d = parseServerInstant(openedAt)
  const weekday = d.toLocaleDateString('es', { weekday: 'short' })
  const day = d.toLocaleDateString('es', {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() === new Date().getFullYear()
      ? {}
      : { year: 'numeric' }),
  })
  return `${weekday} ${day}`
}

export function tripDateInput(openedAt: string): string {
  const d = parseServerInstant(openedAt)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
