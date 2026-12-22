import { describe, expect, test } from 'vitest'
import {
  brandOrder,
  foldKey,
  formatCounts,
  formatLabel,
  groupPurchases,
  readPurchases,
  seriesColor,
} from './priceHistory'
import { bought, litre } from './priceHistory.fixtures'

const same = (raw: string) => raw

describe('readPurchases', () => {
  test('the measure is the one most purchases have', () => {
    const { basis, purchases } = readPurchases([
      bought('2026-01-01', 1.5, { pack: litre(1.5) }),
      bought('2026-01-02', 3, { pack: litre(1.5) }),
      bought('2026-01-03', 2),
    ])
    expect(basis).toBe('l')
    expect(purchases.map((p) => p.value)).toEqual([null, 2, 1])
  })

  test('the price of the package counts as a measure like any other', () => {
    const { basis, purchases } = readPurchases([
      bought('2026-01-01', 2),
      bought('2026-01-02', 3),
      bought('2026-01-03', 1.5, { pack: litre(1.5) }),
    ])
    expect(basis).toBe('unit')
    expect(purchases.map((p) => p.value)).toEqual([null, 3, 2])
  })

  test('a tie goes to the measure bought last', () => {
    const kilo = bought('2026-01-01', 4, { price_per: 'KILOGRAM' })
    const pack = bought('2026-01-02', 6, { pack: { count: 6 } })
    expect(readPurchases([kilo, pack]).basis).toBe('ud')
    expect(
      readPurchases([{ ...kilo, purchased_at: '2026-01-03T12:00:00Z' }, pack])
        .basis,
    ).toBe('kg')
  })

  test('a purchase with no price stays, with no value; undated ones go last', () => {
    const { purchases } = readPurchases([
      bought(null, 1),
      bought('2026-01-01', null),
      bought('2026-01-02', 1),
    ])
    expect(purchases.map((p) => [p.day, p.value])).toEqual([
      ['2026-01-02', 1],
      ['2026-01-01', null],
      [null, 1],
    ])
  })

  test('nothing bought reads as per package', () => {
    expect(readPurchases([])).toEqual({ basis: 'unit', purchases: [] })
  })
})

describe('groupPurchases', () => {
  const { purchases } = readPurchases([
    bought('2026-01-01', 1, { store: 'Aldi', brand: 'Río' }),
    bought('2026-01-02', 2, { store: 'ALDI ', brand: ' rio' }),
    bought('2026-01-03', 3, { store: null, brand: null }),
    bought('2026-01-04', null, { store: 'Lidl', brand: 'Lauki' }),
    bought('2026-01-01', 5, { store: 'Lidl', brand: 'Lauki' }),
  ])

  test('stores join by key, latest purchase first', () => {
    const groups = groupPurchases(purchases, 'store', (s) => s.trim())
    expect(groups.map((g) => [g.key, g.name, g.purchases.length])).toEqual([
      ['lidl', 'Lidl', 2],
      ['', null, 1],
      ['aldi', 'ALDI', 2],
    ])
  })

  test('brands join folded, and the last price skips purchases with none', () => {
    const groups = groupPurchases(purchases, 'brand', same)
    expect(groups.map((g) => [g.key, g.latest?.entry.amount])).toEqual([
      ['lauki', 5],
      ['', 3],
      ['rio', 2],
    ])
  })
})

describe('colours', () => {
  test('brands rank by purchases, and «Sin marca» takes no place', () => {
    const { purchases } = readPurchases([
      bought('2026-01-01', 1),
      bought('2026-01-02', 1),
      bought('2026-01-03', 1, { brand: 'Lauki' }),
      bought('2026-01-04', 1, { brand: 'Río' }),
      bought('2026-01-01', 1, { brand: 'Lauki' }),
    ])
    expect(brandOrder(purchases)).toEqual(['lauki', 'rio'])
  })

  test('a brand reads the same whatever its case, accents and spaces', () => {
    expect(foldKey('  Central   Lechera Río ')).toBe('central lechera rio')
    expect(foldKey(null)).toBe('')
  })

  test('eight colours, then grey', () => {
    const order = 'abcdefghi'.split('')
    expect(seriesColor(order, 'a')).toBe('var(--chart-1)')
    expect(seriesColor(order, 'h')).toBe('var(--chart-8)')
    expect(seriesColor(order, 'i')).toBe('var(--ink-2)')
    expect(seriesColor(order, '')).toBe('var(--ink-2)')
    expect(seriesColor(order, 'z')).toBe('var(--ink-2)')
  })
})

describe('formats', () => {
  test('most bought first, one size whatever its container, weighed as one', () => {
    const { purchases } = readPurchases([
      bought('2026-01-01', 1, { pack: { ...litre(1), container: 'brik' } }),
      bought('2026-01-02', 1, { pack: litre(1) }),
      bought('2026-01-03', 1, { price_per: 'KILOGRAM' }),
      bought('2026-01-04', 1, { pack: { count: 1, container: 'brik' } }),
      bought('2026-01-05', 1),
    ])
    expect(formatCounts(purchases)).toEqual([
      { name: '1 L', count: 2 },
      { name: 'A peso', count: 1 },
    ])
  })

  test('the button names the choice while it fits', () => {
    const all = ['1 L', '1,5 L', '6 × 200 ml', '12 × 330 ml']
    const label = (...chosen: string[]) => formatLabel(all, new Set(chosen))
    expect(label()).toBe('Todos')
    expect(label('1,5 L', '1 L')).toBe('1 L, 1,5 L')
    expect(label('6 × 200 ml', '12 × 330 ml')).toBe('2 formatos')
    expect(label('12 × 330 ml')).toBe('12 × 330 ml')
    expect(
      formatLabel(['1 L', '2 L', '3 L'], new Set(['1 L', '2 L', '3 L'])),
    ).toBe('3 formatos')
  })
})
