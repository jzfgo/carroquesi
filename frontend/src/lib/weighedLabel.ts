import type { LabelRead } from '../types'
import { parseAmount } from './formatPrice'
import { deriveUnit, parseQuantityFactor } from './itemCost'
import { readsLabelWeight } from './ownBrands'

export function labelQuantity(weightG: number): string {
  const kilos = (weightG / 1000).toFixed(3).replace(/\.?0+$/, '')
  return `${kilos.replace('.', ',')} kg`
}

export function labelPricePerKg(label: LabelRead): number {
  return (label.price_per_kg_cents ?? 0) / 100
}

export function labelTotal(label: LabelRead): number {
  return label.total_cents / 100
}

export function labelAgrees(label: LabelRead, lineTotal: number): boolean {
  return label.total_cents === Math.round(lineTotal * 100)
}

export function hasWeight(quantity: string | null): boolean {
  return deriveUnit(quantity).pricePer === 'KILOGRAM'
}

function isOneUnit(quantity: string | null): boolean {
  return !quantity?.trim() || parseQuantityFactor(quantity, null) === 1
}

export function showsWeightChip(line: {
  store: string | null
  quantity: string | null
  ean: string | null
  boughtByWeight: boolean
}): boolean {
  if (!readsLabelWeight(line.store) || hasWeight(line.quantity)) return false
  return (isOneUnit(line.quantity) && !line.ean) || line.boughtByWeight
}

export function labelCode(raw: string): string | null {
  const code = raw.trim()
  if (/^\d{8,24}$/.test(code)) return code
  return /^https:\/\/[^/\s]+\/(?:[^\s]*\/)?01\/\d{14}(?:[/?]\S*)?$/.test(code)
    ? code
    : null
}

export interface LineLabel {
  code: string
  article: string
  reduced: boolean
  priceBefore: number | null
}

export function readPriceBefore(
  text: string,
  paid: number,
  kilos: number,
  paidPerKg: number,
): { total: number; valid: boolean } | null {
  if (text.trim() === '') return null
  const total = parseAmount(text)
  if (total == null) return { total: Number.NaN, valid: false }
  const valid =
    Math.round(total * 100) > Math.round(paid * 100) &&
    total / kilos > paidPerKg
  return { total, valid }
}

export function reductionFields(
  label: LineLabel,
  price: number | null,
  pricePer: string | null,
): { reduced: boolean; price_before: number | null } {
  const before = label.reduced ? label.priceBefore : null
  const keep =
    before != null && price != null && pricePer === 'KILOGRAM' && before > price
  return { reduced: label.reduced, price_before: keep ? before : null }
}
