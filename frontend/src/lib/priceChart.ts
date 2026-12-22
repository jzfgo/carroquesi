import { formatChartDate, SHORT_MONTHS } from './chartDate'
import type { Purchase } from './priceHistory'

export type ChartRange = '1m' | '3m' | '6m' | '1y'

export const CHART_RANGES: {
  value: ChartRange
  label: string
  step: string
  gap: string
}[] = [
  {
    value: '1m',
    label: '1 mes',
    step: 'al día',
    gap: 'Más de una semana sin compras',
  },
  {
    value: '3m',
    label: '3 meses',
    step: 'cada 15 días',
    gap: 'Quincenas sin compras',
  },
  {
    value: '6m',
    label: '6 meses',
    step: 'al mes',
    gap: 'Meses sin compras',
  },
  { value: '1y', label: '1 año', step: 'al mes', gap: 'Meses sin compras' },
]

const DAY_MS = 86_400_000
const MONTHS: Partial<Record<ChartRange, number>> = { '6m': 6, '1y': 12 }
const DAYS = { '1m': 30, '3m': 90 }
const FORTNIGHTS = 6
const MAX_DAYS_JOINED = 7

const parts = (day: string) => day.split('-').map(Number)
const dayNumber = (day: string) => {
  const [y, m, d] = parts(day)
  return Date.UTC(y, m - 1, d) / DAY_MS
}
const dayText = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10)
const monthNumber = (day: string) => {
  const [y, m] = parts(day)
  return y * 12 + m - 1
}

interface Slot {
  step: number
  u: number
}

export function slotOf(
  day: string,
  range: ChartRange,
  today: string,
): Slot | null {
  const months = MONTHS[range]
  if (months) {
    const age = Math.max(0, monthNumber(today) - monthNumber(day))
    if (age >= months) return null
    const step = months - 1 - age
    return { step, u: step / (months - 1) }
  }
  const age = Math.max(0, dayNumber(today) - dayNumber(day))
  if (range === '3m') {
    if (age > DAYS['3m']) return null
    const last = FORTNIGHTS - 1
    const step = last - Math.min(last, Math.floor(age / 15))
    return { step, u: step / last }
  }
  if (age > DAYS['1m']) return null
  const step = DAYS['1m'] - age
  return { step, u: step / DAYS['1m'] }
}

export function firstRange(purchases: Purchase[], today: string): ChartRange {
  const days = purchases.flatMap((p) => (p.day ? [p.day] : [])).sort()
  if (days.length === 0) return '1y'
  return (
    CHART_RANGES.find(({ value }) => slotOf(days[0], value, today))?.value ??
    '1y'
  )
}

export function axisLabels(
  range: ChartRange,
  today: string,
): { u: number; text: string }[] {
  const months = MONTHS[range]
  if (months) {
    return [0, Math.floor((months - 1) / 2), months - 1].map((step) => ({
      u: step / (months - 1),
      text: SHORT_MONTHS[(monthNumber(today) - (months - 1 - step)) % 12],
    }))
  }
  const end = dayNumber(today)
  const start = end - DAYS[range as '1m' | '3m']
  const edge = (n: number) => formatChartDate(dayText(n))
  const middle = (start + end) / 2
  if (range === '1m') {
    return [
      { u: 0, text: edge(start) },
      { u: 0.5, text: edge(middle) },
      { u: 1, text: edge(end) },
    ]
  }
  const monthStarts = Array.from({ length: end - start }, (_, i) => start + i)
    .filter((n) => dayText(n).endsWith('-01'))
    .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
  const month = monthStarts[0]
  return [
    { u: 0, text: edge(start) },
    {
      u: (month - start) / (end - start),
      text: SHORT_MONTHS[monthNumber(dayText(month)) % 12],
    },
    { u: 1, text: edge(end) },
  ]
}

type Point = [number, number]
const f = (n: number) => n.toFixed(1)

export function smoothPath(points: Point[], start: 'M' | 'L'): string {
  let path = `${start}${f(points[0][0])},${f(points[0][1])}`
  if (points.length === 1) return path
  const slopes = points
    .slice(1)
    .map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]))
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0]
    if (i === points.length - 1) return slopes[slopes.length - 1]
    const [a, b] = [slopes[i - 1], slopes[i]]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]
    const [x1, y1] = points[i]
    const third = (x1 - x0) / 3
    path += ` C${f(x0 + third)},${f(y0 + tangents[i - 1] * third)} ${f(x1 - third)},${f(y1 - tangents[i] * third)} ${f(x1)},${f(y1)}`
  }
  return path
}

export interface ChartBox {
  width: number
  top: number
  height: number
  inset: number
  dotInset: number
  tick: number
  bend: number
}

interface ChartSeries {
  key: string
  lines: string[]
  gaps: string[]
  bands: string[]
  dots: { x: number; y: number }[]
}

export interface PriceChart {
  min: number
  max: number
  series: ChartSeries[]
}

interface Mean extends Slot {
  mean: number
  min: number
  max: number
}

function meansByStep(slots: { slot: Slot; value: number }[]): Mean[] {
  const steps = new Map<number, { slot: Slot; values: number[] }>()
  for (const { slot, value } of slots) {
    const at = steps.get(slot.step)
    if (at) at.values.push(value)
    else steps.set(slot.step, { slot, values: [value] })
  }
  return [...steps.values()]
    .sort((a, b) => a.slot.step - b.slot.step)
    .map(({ slot, values }) => ({
      ...slot,
      mean: values.reduce((sum, v) => sum + v, 0) / values.length,
      min: Math.min(...values),
      max: Math.max(...values),
    }))
}

export function buildChart(
  purchases: Purchase[],
  keyOf: (purchase: Purchase) => string,
  range: ChartRange,
  today: string,
  box: ChartBox,
): PriceChart | null {
  const bySeries = new Map<string, { slot: Slot; value: number }[]>()
  const values: number[] = []
  for (const purchase of purchases) {
    const { value, day, entry } = purchase
    if (value === null || day === null || entry.reduced) continue
    const slot = slotOf(day, range, today)
    if (!slot) continue
    const key = keyOf(purchase)
    const points = bySeries.get(key) ?? []
    points.push({ slot, value })
    bySeries.set(key, points)
    values.push(value)
  }
  if (values.length === 0) return null

  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = Math.max(max - min, (max + min) / 4)
  const ceiling = (max + min + span) / 2
  const x = (u: number) => box.inset + u * (box.width - 2 * box.inset)
  const dotX = (u: number) =>
    Math.min(box.width - box.dotInset, Math.max(box.dotInset, x(u)))
  const y = (v: number) => box.top + ((ceiling - v) / span) * box.height
  const joined = range === '1m' ? MAX_DAYS_JOINED : 1

  const series = [...bySeries.entries()].map(([key, slots]): ChartSeries => {
    const runs: Mean[][] = []
    for (const mean of meansByStep(slots)) {
      const run = runs.at(-1)
      if (run && mean.step - run[run.length - 1].step <= joined) run.push(mean)
      else runs.push([mean])
    }
    const drawn: ChartSeries = { key, lines: [], gaps: [], bands: [], dots: [] }
    runs.forEach((run, i) => {
      const first = run[0]
      if (run.length > 1) {
        const edge = (side: 'min' | 'max') =>
          run.map((m): Point => [x(m.u), y(m[side])])
        drawn.lines.push(
          smoothPath(
            run.map((m) => [x(m.u), y(m.mean)]),
            'M',
          ),
        )
        drawn.bands.push(
          `${smoothPath(edge('max'), 'M')} ${smoothPath(edge('min').reverse(), 'L')} Z`,
        )
      } else {
        const at = dotX(first.u)
        drawn.dots.push({ x: at, y: y(first.mean) })
        if (first.max > first.min) {
          drawn.bands.push(
            `M${f(at - box.tick)},${f(y(first.max))} H${f(at + box.tick)} V${f(y(first.min))} H${f(at - box.tick)} Z`,
          )
        }
      }
      if (i === 0) return
      const before = runs[i - 1][runs[i - 1].length - 1]
      const [x0, y0] = [x(before.u), y(before.mean)]
      const [x1, y1] = [x(first.u), y(first.mean)]
      const bend = Math.min(box.bend, (x1 - x0) * 0.6)
      const mid = x1 - bend / 2
      drawn.gaps.push(
        `M${f(x0)},${f(y0)} H${f(x1 - bend)} C${f(mid)},${f(y0)} ${f(mid)},${f(y1)} ${f(x1)},${f(y1)}`,
      )
    })
    return drawn
  })
  return { min, max, series }
}
