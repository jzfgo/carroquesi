import { expect, test } from 'vitest'
import { bandGeometry, priceStats } from './priceChart'
import type { ChartEntry } from './priceNormalization'

function point(
  v: number | null,
  store: string | null,
  day: string,
): ChartEntry {
  return {
    displayAmount: v,
    displayBasis: 'kg',
    store,
    purchased_at: `2026-07-${day}T10:00:00Z`,
    originalAmount: v ?? 0,
    originalPricePer: 'KILOGRAM',
    reduced: false,
    originalBefore: null,
    pack: null,
  }
}

const W = 120
const H = 42
const PAD = 6

function countMoves(path: string): number {
  return (path.match(/M/g) ?? []).length
}

test('one store with several points draws a single line and no band', () => {
  const g = bandGeometry(
    [point(1.0, 'Mercadona', '01'), point(1.2, 'Mercadona', '10')],
    W,
    H,
    PAD,
  )
  expect(g.validCount).toBe(2)
  expect(countMoves(g.avgPathD)).toBe(1)
  expect(g.bandPaths).toHaveLength(0)
  expect(g.hasWidth).toBe(false)
  expect(g.dots).toHaveLength(0)
})

test('two stores overlapping in time draw an average line with a min–max band', () => {
  const g = bandGeometry(
    [
      point(1.0, 'Mercadona', '01'),
      point(1.2, 'Mercadona', '10'),
      point(1.4, 'Carrefour', '01'),
      point(1.6, 'Carrefour', '10'),
    ],
    W,
    H,
    PAD,
  )
  expect(g.hasWidth).toBe(true)
  expect(g.bandPaths).toHaveLength(1)
  expect(countMoves(g.avgPathD)).toBe(1)
  expect(g.dots).toHaveLength(0)
})

test('two stores that never share a moment break the line instead of bridging', () => {
  const g = bandGeometry(
    [
      point(1.0, 'Mercadona', '01'),
      point(1.1, 'Mercadona', '05'),
      point(1.5, 'Carrefour', '20'),
      point(1.6, 'Carrefour', '25'),
    ],
    W,
    H,
    PAD,
  )
  expect(countMoves(g.avgPathD)).toBe(2)
  expect(g.hasWidth).toBe(false)
})

test('a store seen once is a dot, not part of the line', () => {
  const g = bandGeometry(
    [
      point(1.0, 'Mercadona', '01'),
      point(1.2, 'Mercadona', '10'),
      point(2.0, 'Lidl', '05'),
    ],
    W,
    H,
    PAD,
  )
  expect(g.dots).toHaveLength(1)
  expect(countMoves(g.avgPathD)).toBe(1)
})

test('when every store is seen only once there is no line, only dots', () => {
  const g = bandGeometry(
    [point(1.0, 'Mercadona', '01'), point(1.4, 'Carrefour', '10')],
    W,
    H,
    PAD,
  )
  expect(g.avgPathD).toBe('')
  expect(g.bandPaths).toHaveLength(0)
  expect(g.dots).toHaveLength(2)
  expect(g.validCount).toBe(2)
})

test('gap records without a plottable price are excluded from the geometry', () => {
  const g = bandGeometry(
    [
      point(1.0, 'Mercadona', '01'),
      point(1.2, 'Mercadona', '10'),
      point(null, 'Mercadona', '15'),
    ],
    W,
    H,
    PAD,
  )
  expect(g.validCount).toBe(2)
})

test('a reduced price is a hollow point, off the line and out of the band', () => {
  const g = bandGeometry(
    [
      point(12.6, 'Mercadona', '01'),
      { ...point(8.82, 'Mercadona', '05'), reduced: true },
      point(12.6, 'Mercadona', '10'),
    ],
    W,
    H,
    PAD,
  )
  expect(g.hollow).toHaveLength(1)
  expect(countMoves(g.avgPathD)).toBe(1)
  expect(g.dots).toHaveLength(0)
  expect(g.hollow[0].y).toBeGreaterThan(H / 2)
  expect(g.hollow[0].y).toBeLessThanOrEqual(H - PAD)
})

test('the minimum and maximum skip a reduced price; the latest does not', () => {
  const s = priceStats([
    { ...point(8.82, 'Mercadona', '10'), reduced: true },
    point(12.6, 'Mercadona', '05'),
    point(11.95, 'Mercadona', '01'),
  ])
  expect(s.min).toBe(11.95)
  expect(s.max).toBe(12.6)
  expect(s.latest?.displayAmount).toBe(8.82)
  expect(s.hasReduced).toBe(true)
})

test('spelling variants of one store stay a single line, not two', () => {
  const g = bandGeometry(
    [point(1.0, 'Mercadona', '01'), point(1.2, 'MERCADONA', '10')],
    W,
    H,
    PAD,
  )
  expect(g.dots).toHaveLength(0)
  expect(countMoves(g.avgPathD)).toBe(1)
})

test('the band pinches where two stores cross between their points', () => {
  const g = bandGeometry(
    [
      point(1.0, 'Mercadona', '01'),
      point(2.0, 'Mercadona', '11'),
      point(2.0, 'Carrefour', '01'),
      point(1.0, 'Carrefour', '11'),
    ],
    W,
    H,
    PAD,
  )
  const [band] = g.bandPaths
  expect(band.match(/60\.0,21\.0/g)).toHaveLength(2)
  expect(band.startsWith('M6.0,6.0 L60.0,21.0 L114.0,6.0')).toBe(true)
})

test('the crossing is found between the right points of a longer line', () => {
  const g = bandGeometry(
    [
      point(1.0, 'Mercadona', '01'),
      point(2.0, 'Mercadona', '11'),
      point(2.0, 'Carrefour', '01'),
      point(1.8, 'Carrefour', '06'),
      point(1.0, 'Carrefour', '11'),
    ],
    W,
    H,
    PAD,
  )
  const [band] = g.bandPaths
  expect(band.match(/72\.5,17\.5/g)).toHaveLength(2)
  expect(band.split(' ')).toHaveLength(9)
})

test.each([
  ['starts late', '06', '11', 2.0, 1.0],
  ['ends early', '01', '06', 0.8, 2.0],
])(
  'a store that %s adds no crossing where it is absent',
  (_, from, to, vFrom, vTo) => {
    const g = bandGeometry(
      [
        point(1.0, 'Mercadona', '01'),
        point(2.0, 'Mercadona', '11'),
        point(vFrom, 'Carrefour', from),
        point(vTo, 'Carrefour', to),
      ],
      W,
      H,
      PAD,
    )
    expect(g.avgPathD.split(' ')).toHaveLength(4)
  },
)
