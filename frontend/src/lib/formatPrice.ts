import type { PriceBasis } from './itemCost'

const NBSP = ' '

const FIGURE = new Intl.NumberFormat('es-ES', {
  useGrouping: 'always',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function formatFigure(amount: number): string {
  return FIGURE.format(amount)
}

export function formatAmount(amount: number): string {
  return `${formatFigure(amount)}${NBSP}€`
}

export function unitPriceSuffix(
  pricePer: string | null | undefined,
  caps = false,
): string {
  const unit = pricePer === 'KILOGRAM' ? 'kg' : 'ud'
  return `€/${caps ? unit.toUpperCase() : unit}`
}

export function formatUnitPrice(
  amount: number,
  pricePer: string | null | undefined,
  caps = false,
): string {
  return `${formatFigure(amount)}${NBSP}${unitPriceSuffix(pricePer, caps)}`
}

const BASIS_UNIT: Record<PriceBasis, string> = {
  kg: 'kg',
  l: 'L',
  ud: 'ud',
  unit: 'ud',
}

export function formatBasisPrice(
  amount: number,
  basis: PriceBasis,
  caps = false,
): string {
  const unit = caps ? BASIS_UNIT[basis].toUpperCase() : BASIS_UNIT[basis]
  return `${formatFigure(amount)}${NBSP}€/${unit}`
}

export function savedPercent(before: number, paid: number): number {
  return Math.round(((before - paid) / before) * 100)
}

export function parseAmount(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const plain = trimmed.includes(',')
    ? trimmed.replaceAll('.', '').replace(',', '.')
    : trimmed
  const n = parseFloat(plain)
  return Number.isFinite(n) && n >= 0 ? n : null
}
