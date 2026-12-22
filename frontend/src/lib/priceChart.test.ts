import { describe, expect, test } from 'vitest'
import {
  axisLabels,
  buildChart,
  type ChartRange,
  firstRange,
  slotOf,
  smoothPath,
} from './priceChart'
import { readPurchases } from './priceHistory'
import { bought } from './priceHistory.fixtures'

const TODAY = '2026-12-22'
const BOX = {
  width: 402,
  top: 8,
  height: 134,
  inset: 0,
  dotInset: 7,
  tick: 3,
  bend: 26,
}

const chartOf = (
  entries: ReturnType<typeof bought>[],
  range: ChartRange = '1y',
) =>
  buildChart(
    readPurchases(entries).purchases,
    (p) => p.entry.store ?? '',
    range,
    TODAY,
    BOX,
  )

describe('slotOf', () => {
  test.each([
    ['2026-01-01', '1y', 0, 0],
    ['2026-12-01', '1y', 11, 1],
    ['2026-07-31', '6m', 0, 0],
    ['2026-09-23', '3m', 0, 0],
    ['2026-12-08', '3m', 5, 1],
    ['2026-12-07', '3m', 4, 0.8],
    ['2026-11-22', '1m', 0, 0],
    ['2026-12-07', '1m', 15, 0.5],
    ['2026-12-23', '1m', 30, 1],
  ] as const)('%s in %s', (day, range, step, u) => {
    expect(slotOf(day, range, TODAY)).toEqual({ step, u })
  })

  test.each([
    ['2025-12-31', '1y'],
    ['2026-06-30', '6m'],
    ['2026-09-22', '3m'],
    ['2026-11-21', '1m'],
  ] as const)('%s is before %s', (day, range) => {
    expect(slotOf(day, range, TODAY)).toBeNull()
  })

  test('months count across a new year', () => {
    expect(slotOf('2025-11-30', '6m', '2026-02-01')).toEqual({
      step: 2,
      u: 0.4,
    })
  })
})

test.each([
  ['2026-12-01', '1m'],
  ['2026-10-01', '3m'],
  ['2026-07-01', '6m'],
  ['2026-03-01', '1y'],
  ['2024-03-01', '1y'],
])('a first purchase on %s opens on %s', (day, range) => {
  const { purchases } = readPurchases([bought(TODAY, 1), bought(day, 1)])
  expect(firstRange(purchases, TODAY)).toBe(range)
})

test('with no dated purchase the range is a year', () => {
  expect(firstRange([], TODAY)).toBe('1y')
})

test.each([
  ['1y', ['ene', 'jun', 'dic']],
  ['6m', ['jul', 'sep', 'dic']],
  ['3m', ['23 sep', 'nov', '22 dic']],
  ['1m', ['22 nov', '7 dic', '22 dic']],
] as const)('the axis of %s', (range, texts) => {
  expect(axisLabels(range, TODAY).map((l) => l.text)).toEqual(texts)
})

test.each([
  ['1y', 5 / 11],
  ['6m', 2 / 5],
  ['3m', 39 / 90],
  ['1m', 0.5],
] as const)('the middle label of %s sits at its own date', (range, u) => {
  const labels = axisLabels(range, TODAY)
  expect(labels[0].u).toBe(0)
  expect(labels[1].u).toBeCloseTo(u)
  expect(labels[2].u).toBe(1)
})

test('an undated purchase does not pick the range', () => {
  const { purchases } = readPurchases([bought(null, 1), bought(TODAY, 1)])
  expect(firstRange(purchases, TODAY)).toBe('1m')
})

test('a steady climb keeps a slope between its two sides', () => {
  expect(
    smoothPath(
      [
        [0, 0],
        [30, 30],
        [60, 90],
      ],
      'M',
    ),
  ).toBe(
    'M0.0,0.0 C10.0,10.0 20.0,16.7 30.0,30.0 C40.0,43.3 50.0,70.0 60.0,90.0',
  )
})

test('a smooth path stays within its values at a peak', () => {
  expect(
    smoothPath(
      [
        [0, 0],
        [30, 30],
        [60, 0],
      ],
      'M',
    ),
  ).toBe(
    'M0.0,0.0 C10.0,10.0 20.0,30.0 30.0,30.0 C40.0,30.0 50.0,10.0 60.0,0.0',
  )
})

describe('buildChart', () => {
  test('a step draws the mean, and the band its minimum and maximum', () => {
    const chart = chartOf([
      bought('2026-11-02', 1),
      bought('2026-11-20', 3),
      bought('2026-12-02', 2),
    ])!
    expect([chart.min, chart.max]).toEqual([1, 3])
    const [series] = chart.series
    expect(series.lines).toEqual([
      'M365.5,75.0 C377.6,75.0 389.8,75.0 402.0,75.0',
    ])
    expect(series.bands).toEqual([
      'M365.5,8.0 C377.6,30.3 389.8,52.7 402.0,75.0 L402.0,75.0 C389.8,97.3 377.6,119.7 365.5,142.0 Z',
    ])
    expect(series.gaps).toEqual([])
    expect(series.dots).toEqual([])
  })

  test('an empty month holds the last price with a dashed line', () => {
    const [series] = chartOf([
      bought('2026-10-02', 2),
      bought('2026-12-02', 2),
    ])!.series
    expect(series.lines).toEqual([])
    expect(series.gaps).toEqual([
      'M328.9,75.0 H376.0 C389.0,75.0 389.0,75.0 402.0,75.0',
    ])
    expect(series.dots.map((d) => Math.round(d.x))).toEqual([329, 395])
  })

  test('a short gap bends over part of its width, and one price has no band', () => {
    const chart = buildChart(
      readPurchases([bought('2026-12-01', 1), bought('2026-12-09', 1)])
        .purchases,
      () => '',
      '1m',
      TODAY,
      { ...BOX, width: 120, inset: 4, dotInset: 4, bend: 26 },
    )!
    const [series] = chart.series
    expect(series.dots.map((d) => d.x)).toEqual([
      expect.closeTo(4 + (9 / 30) * 112, 5),
      expect.closeTo(4 + (17 / 30) * 112, 5),
    ])
    expect(series.gaps[0]).toContain('H49.5')
    expect(series.bands).toEqual([])
  })

  test('an undated purchase stays out', () => {
    expect(chartOf([bought(null, 9), bought('2026-12-02', 2)])!.max).toBe(2)
  })

  test('in a month, seven days join and eight do not', () => {
    const joined = chartOf(
      [bought('2026-12-01', 1), bought('2026-12-08', 1)],
      '1m',
    )!
    expect(joined.series[0].gaps).toHaveLength(0)
    const apart = chartOf(
      [bought('2026-12-01', 1), bought('2026-12-09', 1)],
      '1m',
    )!
    expect(apart.series[0].gaps).toHaveLength(1)
  })

  test('the axis covers at least half of the central price', () => {
    const [series] = chartOf([
      bought('2026-01-02', 1.9),
      bought('2026-12-02', 2.1),
    ])!.series
    const [low, high] = series.dots.map((d) => d.y)
    expect(low - high).toBeCloseTo((0.2 / 1) * 134)
    expect((low + high) / 2).toBeCloseTo(75)
  })

  test('a lone step with several prices has a short band', () => {
    const [series] = chartOf([
      bought('2026-01-02', 1),
      bought('2026-01-03', 3),
    ])!.series
    expect(series.bands).toEqual(['M4.0,8.0 H10.0 V142.0 H4.0 Z'])
  })

  test('stores never join', () => {
    const chart = chartOf([
      bought('2026-11-02', 1, { store: 'Aldi' }),
      bought('2026-12-02', 2, { store: 'Lidl' }),
    ])!
    expect(chart.series).toHaveLength(2)
    expect(chart.series.every((s) => s.lines.length === 0)).toBe(true)
  })

  test('a reduced price and one with another measure stay out', () => {
    const chart = chartOf([
      bought('2026-12-01', 2),
      bought('2026-12-02', 2),
      bought('2026-12-02', 0.5, { reduced: true }),
      bought('2026-12-02', 9, { price_per: 'KILOGRAM' }),
    ])!
    expect([chart.min, chart.max]).toEqual([2, 2])
  })

  test('nothing to draw in the range', () => {
    expect(chartOf([bought('2026-01-01', 2)], '1m')).toBeNull()
  })
})
