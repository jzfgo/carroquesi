import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ListItem } from '../types'
import {
  computeCostSummary,
  lineAmount,
  type PackFormat,
  parseQuantityFactor,
  tripDateLabel,
  tripDayLabel,
  unitPrice,
} from './itemCost'
import vectors from './quantityVectors.json'

function makeItem(overrides: Partial<ListItem> = {}): ListItem {
  return {
    id: '1',
    list_id: 'list-1',
    name: 'Test item',
    quantity: null,
    purchased_quantity: null,
    brand: null,
    stores: [],
    purchased: false,
    purchased_at: null,
    purchase_has_receipt: false,
    bought_by_weight: false,
    ean: null,
    price: null,
    price_per: null,
    price_store: null,
    added_by: 'user-1',
    created_at: '2026-01-01T00:00:00',
    updated_at: '2026-01-01T00:00:00',
    ...overrides,
  }
}

describe('computeCostSummary — purchased_quantity', () => {
  it('uses quantity when item is not purchased', () => {
    const item = makeItem({ price: 2.0, quantity: '3', purchased: false })
    const result = computeCostSummary([item])
    expect(result?.total).toBeCloseTo(6.0)
  })

  it('uses purchased_quantity when purchased and set', () => {
    const item = makeItem({
      price: 1.79,
      price_per: 'KILOGRAM',
      quantity: '2',
      purchased_quantity: '487g',
      purchased: true,
      purchased_at: '2026-05-31T10:00:00',
    })
    const result = computeCostSummary([item])
    expect(result?.total).toBeCloseTo(0.872, 2)
  })

  it('falls back to quantity when purchased but purchased_quantity is null', () => {
    const item = makeItem({
      price: 1.0,
      quantity: '3',
      purchased_quantity: null,
      purchased: true,
      purchased_at: '2026-05-31T10:00:00',
    })
    const result = computeCostSummary([item])
    expect(result?.total).toBeCloseTo(3.0)
  })

  it('marks partial=true when purchased_quantity is unresolvable per-kg', () => {
    const item = makeItem({
      price: 1.79,
      price_per: 'KILOGRAM',
      quantity: '2',
      purchased_quantity: 'unknown',
      purchased: true,
      purchased_at: '2026-05-31T10:00:00',
    })
    const result = computeCostSummary([item])
    expect(result).toBeNull()
  })

  it('marks the total partial when a per-kilo item has no weight', () => {
    const weighed = makeItem({ price: 1.79, price_per: 'KILOGRAM' })
    const counted = makeItem({ price: 2, quantity: '3' })
    expect(computeCostSummary([weighed, counted])).toEqual({
      total: 6,
      partial: true,
    })
  })
})

describe('lineAmount', () => {
  it('is unknown without a quantity', () => {
    expect(lineAmount(2.5, null, null)).toBeNull()
    expect(lineAmount(2.5, null, '')).toBeNull()
  })

  it('is unknown when a per-kilo line has no weight', () => {
    expect(lineAmount(9, 'KILOGRAM', '1 l')).toBeNull()
    expect(lineAmount(9, 'KILOGRAM', '3')).toBeNull()
  })

  it('multiplies the price by the quantity', () => {
    expect(lineAmount(2.5, null, '2')).toBe(5)
    expect(lineAmount(9, 'KILOGRAM', '500 g')).toBe(4.5)
  })
})

describe('tripDayLabel', () => {
  afterEach(() => vi.useRealTimers())

  it('prints weekday, day and month, and the year only when it is another one', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-27T12:00:00Z'))
    expect(tripDayLabel('2026-12-19T10:00:00')).toBe('sáb 19 dic')
    expect(tripDayLabel('2025-12-19T10:00:00')).toBe('vie 19 dic 2025')
  })
})

describe('tripDateLabel', () => {
  afterEach(() => vi.useRealTimers())

  function pinNow() {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-15T12:00:00Z'))
  }

  it('a trip dated today reads «hoy» — closed or proto', () => {
    pinNow()
    expect(tripDateLabel('2026-08-15T09:00:00', false)).toBe('hoy')
    expect(tripDateLabel('2026-08-15T09:00:00', true)).toBe('hoy')
  })

  it('a proto in the current month is weekday + day, no month', () => {
    pinNow()
    expect(tripDateLabel('2026-08-03T10:00:00', true)).toBe('lunes 3')
  })

  it('a proto outside the current month drops the weekday for day + month', () => {
    pinNow()
    expect(tripDateLabel('2026-07-21T10:00:00', true)).toBe('21 jul')
  })

  it('a date in an earlier year carries the year', () => {
    pinNow()
    expect(tripDateLabel('2025-07-21T10:00:00', true)).toBe('21 jul 2025')
    expect(tripDateLabel('2025-07-22T10:00:00', false)).toBe('22 jul 2025')
  })

  it('a closed trip always prints day + short month', () => {
    pinNow()
    expect(tripDateLabel('2026-07-22T10:00:00', false)).toBe('22 jul')
  })
})

describe('shared quantity vectors', () => {
  it.each(vectors.factor)(
    'parseQuantityFactor($quantity, $price_per) → $expected',
    ({ quantity, price_per, expected }) => {
      const result = parseQuantityFactor(quantity, price_per)
      if (expected === null) expect(result).toBeNull()
      else expect(result).toBeCloseTo(expected)
    },
  )

  it.each(vectors.unit_price)(
    'unitPrice($price, $quantity, $price_per, $pack) → $value/$basis',
    ({ price, quantity, price_per, pack, value, basis }) => {
      const result = unitPrice(
        price,
        quantity,
        price_per,
        pack as PackFormat | null,
      )
      expect(result.value).toBeCloseTo(value)
      expect(result.basis).toBe(basis)
    },
  )
})
