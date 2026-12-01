import type { MatchedLine, UnmatchedLine } from '../types'
import { deriveUnit, type PackFormat, parseQuantityFactor } from './itemCost'
import { toDateInputValue } from './receiptDate'
import type { LineLabel } from './weighedLabel'

export type ReceiptLine = MatchedLine | UnmatchedLine

export interface ItemRef {
  id: string
  name: string
  purchased: boolean
  purchased_at: string | null
  brand: string | null
  stores: string[]
  quantity: string | null
  price: number | null
  price_per: 'KILOGRAM' | null
  purchased_quantity: string | null
  ean: string | null
  bought_by_weight: boolean
  pack: PackFormat | null
}

export type LineResolution =
  | { kind: 'matched'; itemId: string; itemName: string; brand: string | null }
  | { kind: 'linked'; itemId: string; itemName: string; brand: string | null }
  | { kind: 'created'; name: string; brand: string | null; ean: string | null }
  | { kind: 'unassigned' }

export interface LineState {
  included: boolean
  resolution: LineResolution
  lineTotal?: number | null
  quantity?: string | null
  unitPrice?: number | null
  label?: LineLabel | null
  pack?: PackFormat | null
  packFor?: string | null
}

export function isNamed(resolution: LineResolution): boolean {
  return resolution.kind !== 'unassigned'
}

export function isDiscountLine(line: ReceiptLine): boolean {
  return line.line_total < 0 || line.unit_price < 0
}

export function resolutionItemId(resolution: LineResolution): string | null {
  return resolution.kind === 'matched' || resolution.kind === 'linked'
    ? resolution.itemId
    : null
}

export function resolutionName(resolution: LineResolution): string | null {
  if (resolution.kind === 'matched' || resolution.kind === 'linked') {
    return resolution.itemName
  }
  if (resolution.kind === 'created') return resolution.name
  return null
}

export function withBrandSigil(name: string, brand: string | null): string {
  if (!brand) return name
  const value = /\s/.test(brand) ? `"${brand}"` : brand
  return `${name} #${value}`
}

export function quantityString(line: ReceiptLine): string {
  if (line.price_type === 'KILOGRAM' && line.quantity != null) {
    return line.quantity < 1
      ? `${Math.round(line.quantity * 1000)}g`
      : `${line.quantity}kg`
  }
  if (line.price_type === 'MULTI' && line.quantity != null) {
    return String(Math.round(line.quantity))
  }
  return '1'
}

export function quantityDisplay(line: ReceiptLine): string {
  if (line.price_type === 'KILOGRAM' && line.quantity != null) {
    if (line.quantity < 1) return `${Math.round(line.quantity * 1000)} g`
    return `${line.quantity.toLocaleString('es-ES')} kg`
  }
  if (line.price_type === 'MULTI' && line.quantity != null) {
    return String(Math.round(line.quantity))
  }
  return '1'
}

export function effectiveQuantity(
  line: ReceiptLine,
  state?: LineState,
): string {
  return state?.quantity ?? quantityString(line)
}

export function effectivePricePer(
  line: ReceiptLine,
  state?: LineState,
): 'KILOGRAM' | null {
  return deriveUnit(effectiveQuantity(line, state)).pricePer
}

export function effectiveQuantityDisplay(
  line: ReceiptLine,
  state?: LineState,
): string {
  return state?.quantity != null ? state.quantity.trim() : quantityDisplay(line)
}

export const QUANTITY_EPSILON = 0.0005

export function sameQuantityText(a: string, b: string): boolean {
  const perA = deriveUnit(a).pricePer
  if (perA !== deriveUnit(b).pricePer) return false
  const fa = parseQuantityFactor(a, perA)
  const fb = parseQuantityFactor(b, perA)
  if (fa == null || fb == null) return false
  return Math.abs(fa - fb) < QUANTITY_EPSILON
}

export function unitPriceToTotal(
  price: number,
  quantity: string,
): number | null {
  const factor = parseQuantityFactor(quantity, deriveUnit(quantity).pricePer)
  if (factor == null) return null
  return Math.round(price * factor * 100) / 100
}

export function lineTotal(line: ReceiptLine): number {
  return line.line_total
}

export function effectiveLineTotal(
  line: ReceiptLine,
  state?: LineState,
): number {
  return state?.lineTotal ?? lineTotal(line)
}

export function effectiveUnitPrice(
  line: ReceiptLine,
  state?: LineState,
): number {
  if (state?.unitPrice != null) return state.unitPrice
  if (state?.lineTotal == null && state?.quantity == null) {
    return line.unit_price
  }
  const total = effectiveLineTotal(line, state)
  const factor = parseQuantityFactor(
    effectiveQuantity(line, state),
    effectivePricePer(line, state),
  )
  return factor != null && factor > 0 ? total / factor : total
}

export function formatReceiptDate(raw: string | null): string | null {
  const iso = toDateInputValue(raw)
  if (!iso) return null
  const [y, m, d] = iso.split('-').map(Number)
  const now = new Date()
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    ...(y === now.getFullYear() ? {} : { year: 'numeric' }),
  })
}
