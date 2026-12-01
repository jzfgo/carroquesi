import type { PriceEntry } from '../types'
import { type PackFormat, type PriceBasis, unitPrice } from './itemCost'
import { compareServerInstants } from './serverInstant'

export interface ChartEntry {
  displayAmount: number | null
  displayBasis: PriceBasis
  store: string | null
  purchased_at: string | null
  originalAmount: number
  originalPricePer: string | null
  reduced: boolean
  originalBefore: number | null
  pack: PackFormat | null
}

interface NormalizationResult {
  entries: ChartEntry[]
  isNormalized: boolean
  hasGaps: boolean
}

export function normalizeEntries(entries: PriceEntry[]): NormalizationResult {
  const priced = entries
    .filter((e): e is PriceEntry & { amount: number } => e.amount !== null)
    .map((e) => ({
      e,
      unit: unitPrice(
        e.amount,
        e.quantity ?? null,
        e.price_per,
        e.pack ?? null,
      ),
    }))

  const basis = sharedBasis(
    priced.map((p) => ({ basis: p.unit.basis, at: p.e.purchased_at ?? null })),
  )
  let isNormalized = false
  let hasGaps = false

  const normalized = priced.map(({ e, unit }): ChartEntry => {
    const displayAmount = unit.basis === basis ? unit.value : null
    if (displayAmount === null) hasGaps = true
    else if (basis !== 'unit' && e.price_per !== 'KILOGRAM') isNormalized = true
    return {
      displayAmount,
      displayBasis: basis,
      store: e.store,
      purchased_at: e.purchased_at ?? null,
      originalAmount: e.amount,
      originalPricePer: e.price_per,
      reduced: e.reduced,
      originalBefore: e.price_before ?? null,
      pack: e.pack ?? null,
    }
  })

  return { entries: normalized, isNormalized, hasGaps }
}

function sharedBasis(
  entries: { basis: PriceBasis; at: string | null }[],
): PriceBasis {
  const counts = new Map<PriceBasis, number>()
  for (const { basis } of entries) {
    if (basis !== 'unit') counts.set(basis, (counts.get(basis) ?? 0) + 1)
  }
  const newestFirst = [...entries].sort((a, b) => {
    if (a.at === b.at) return 0
    if (a.at === null) return 1
    if (b.at === null) return -1
    return compareServerInstants(b.at, a.at)
  })
  let best: PriceBasis = 'unit'
  let most = 0
  for (const { basis } of newestFirst) {
    const n = counts.get(basis) ?? 0
    if (n > most) {
      best = basis
      most = n
    }
  }
  return best
}
