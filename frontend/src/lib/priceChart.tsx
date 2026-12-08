/* eslint-disable react-refresh/only-export-components --
   This module is a set of pure chart helpers plus one small SVG component that
   draws from them. They belong together, and fast-refresh has nothing to keep
   warm here. */
import type { PriceBasis } from './itemCost'
import type { ChartEntry } from './priceNormalization'
import { parseServerInstant } from './serverInstant'
import { storeKey } from './storeKey'

const SHORT_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
]

export function formatChartDate(iso: string): string {
  const m = iso.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return '—'
  const day = parseInt(m[3], 10)
  const monthIdx = parseInt(m[2], 10) - 1
  const month = SHORT_MONTHS[monthIdx] ?? ''
  return `${day} ${month}`.trim()
}

interface CurveGeometry {
  pathD: string
  areaPaths: string[]
  gapX: number[]
  hollow: { x: number; y: number }[]
  validCount: number
}

function curveGeometry(
  records: ChartEntry[],
  w: number,
  h: number,
  pad: number,
): CurveGeometry {
  const reversed = [...records].reverse()
  const validAmounts = reversed
    .map((r) => r.displayAmount)
    .filter((a): a is number => a !== null)

  const timestamps = reversed.map((r) =>
    r.purchased_at ? parseServerInstant(r.purchased_at).getTime() : null,
  )
  const validTs = timestamps.filter((t): t is number => t !== null)
  const minMs = validTs.length > 0 ? Math.min(...validTs) : 0
  const maxMs = validTs.length > 0 ? Math.max(...validTs) : 0
  const timeRange = maxMs - minMs
  const getX = (i: number): number => {
    const evenX =
      reversed.length === 1
        ? w / 2
        : pad + (i / (reversed.length - 1)) * (w - 2 * pad)
    if (timeRange === 0 || timestamps[i] === null) return evenX
    return pad + ((timestamps[i]! - minMs) / timeRange) * (w - 2 * pad)
  }

  const min = validAmounts.length > 0 ? Math.min(...validAmounts) : 0
  const max = validAmounts.length > 0 ? Math.max(...validAmounts) : 0
  const range = max - min || 1
  const getY = (amount: number) =>
    min === max ? h / 2 : pad + ((max - amount) / range) * (h - 2 * pad)

  const all = reversed.map((r, i) => {
    const x = getX(i)
    if (r.displayAmount === null) return { x, y: null as number | null, r }
    return { x, y: getY(r.displayAmount), r }
  })
  const pts = all.filter((p) => !(p.r.reduced && p.y !== null))
  const hollow = all
    .filter((p) => p.r.reduced && p.y !== null)
    .map((p) => ({ x: p.x, y: p.y! }))

  const pathD = pts
    .map((pt, i) => {
      if (pt.y === null) return null
      const prev = i > 0 ? pts[i - 1] : null
      const cmd = prev === null || prev.y === null ? 'M' : 'L'
      return `${cmd}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`
    })
    .filter(Boolean)
    .join(' ')

  const areaPaths: string[] = []
  let runStart: number | null = null
  for (let i = 0; i <= pts.length; i++) {
    const isValid = i < pts.length && pts[i].y !== null
    if (isValid && runStart === null) {
      runStart = i
    } else if (!isValid && runStart !== null) {
      const run = pts.slice(runStart, i)
      if (run.length >= 2) {
        const runLine = run
          .map(
            (p, j) =>
              `${j === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y!.toFixed(1)}`,
          )
          .join(' ')
        areaPaths.push(
          `${runLine} L${run[run.length - 1].x.toFixed(1)},${h} L${run[0].x.toFixed(1)},${h} Z`,
        )
      }
      runStart = null
    }
  }

  const gapX = pts.filter((p) => p.y === null).map((p) => p.x)

  const validCount = pts.filter((p) => p.y !== null).length
  return { pathD, areaPaths, gapX, hollow, validCount }
}

interface SparklineProps {
  records: ChartEntry[]
  width?: number
  height?: number
  pad?: number
  strokeWidth?: number
  className?: string
}

export function Sparkline({
  records,
  width = 60,
  height = 28,
  pad = 4,
  strokeWidth = 1.5,
  className = 'phs__sparkline',
}: SparklineProps) {
  const { pathD, areaPaths, gapX, hollow, validCount } = curveGeometry(
    records,
    width,
    height,
    pad,
  )

  if (validCount < 2) {
    const dots = pointsForDots(records, width, pad)
    return (
      <svg className={className} viewBox={`0 0 ${width} ${height}`}>
        {dots.map((d, i) =>
          d.reduced ? (
            <HollowPoint key={i} x={d.x} y={height / 2} />
          ) : (
            <circle
              key={i}
              cx={d.x.toFixed(1)}
              cy={height / 2}
              r="2"
              fill="var(--color-primary, #0a84ff)"
              opacity={d.valid ? undefined : '0.5'}
            />
          ),
        )}
      </svg>
    )
  }

  return (
    <svg
      className={className}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
    >
      {areaPaths.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="var(--color-primary-bg, rgba(10,132,255,0.15))"
        />
      ))}
      {pathD && (
        <path
          d={pathD}
          stroke="var(--color-primary, #0a84ff)"
          strokeWidth={strokeWidth}
          fill="none"
        />
      )}
      {gapX.map((x, i) => (
        <circle
          key={i}
          cx={x.toFixed(1)}
          cy={height / 2}
          r="2"
          fill="var(--color-primary, #0a84ff)"
          opacity="0.5"
        />
      ))}
      {hollow.map((p, i) => (
        <HollowPoint key={`h${i}`} x={p.x} y={p.y} />
      ))}
    </svg>
  )
}

function HollowPoint({ x, y }: { x: number; y: number }) {
  return (
    <circle
      className="price-hollow"
      cx={x.toFixed(1)}
      cy={y.toFixed(1)}
      r="3"
      fill="var(--paper-0)"
      stroke="var(--ink-1)"
      strokeWidth="1.5"
    />
  )
}

function pointsForDots(
  records: ChartEntry[],
  w: number,
  pad: number,
): { x: number; valid: boolean; reduced: boolean }[] {
  const reversed = [...records].reverse()
  const timestamps = reversed.map((r) =>
    r.purchased_at ? parseServerInstant(r.purchased_at).getTime() : null,
  )
  const validTs = timestamps.filter((t): t is number => t !== null)
  const minMs = validTs.length > 0 ? Math.min(...validTs) : 0
  const maxMs = validTs.length > 0 ? Math.max(...validTs) : 0
  const timeRange = maxMs - minMs
  return reversed.map((r, i) => {
    const evenX =
      reversed.length === 1
        ? w / 2
        : pad + (i / (reversed.length - 1)) * (w - 2 * pad)
    const x =
      timeRange === 0 || timestamps[i] === null
        ? evenX
        : pad + ((timestamps[i]! - minMs) / timeRange) * (w - 2 * pad)
    return {
      x,
      valid: r.displayAmount !== null,
      reduced: r.reduced && r.displayAmount !== null,
    }
  })
}

interface PriceStats {
  min: number | null
  max: number | null
  latest: ChartEntry | null
  displayBasis: PriceBasis
  hasValid: boolean
  hasReduced: boolean
}

export function priceStats(records: ChartEntry[]): PriceStats {
  const valid = records
    .filter((r) => !r.reduced)
    .map((r) => r.displayAmount)
    .filter((a): a is number => a !== null)
  const latest = records[0] ?? null
  return {
    min: valid.length > 0 ? Math.min(...valid) : null,
    max: valid.length > 0 ? Math.max(...valid) : null,
    latest,
    displayBasis: latest?.displayBasis ?? 'unit',
    hasValid: valid.length > 0,
    hasReduced: records.some((r) => r.reduced && r.displayAmount !== null),
  }
}

interface BandGeometry {
  bandPaths: string[]
  avgPathD: string
  dots: { x: number; y: number }[]
  hollow: { x: number; y: number }[]
  hasWidth: boolean
  validCount: number
}

interface StoreSeries {
  first: number
  last: number
  ts: number[]
  vs: number[]
}

export function bandGeometry(
  records: ChartEntry[],
  w: number,
  h: number,
  pad: number,
): BandGeometry {
  const priced = records
    .filter(
      (r): r is ChartEntry & { displayAmount: number; purchased_at: string } =>
        r.displayAmount !== null && r.purchased_at !== null,
    )
    .map((r) => ({
      key: r.store ? storeKey(r.store) : '__none__',
      t: parseServerInstant(r.purchased_at).getTime(),
      v: r.displayAmount,
      reduced: r.reduced,
    }))

  const validCount = priced.length

  const allT = priced.map((p) => p.t)
  const allV = priced.map((p) => p.v)
  const minT = allT.length ? Math.min(...allT) : 0
  const maxT = allT.length ? Math.max(...allT) : 0
  const tRange = maxT - minT
  const minV = allV.length ? Math.min(...allV) : 0
  const maxV = allV.length ? Math.max(...allV) : 0
  const vRange = maxV - minV || 1
  const getX = (t: number) =>
    tRange === 0 ? w / 2 : pad + ((t - minT) / tRange) * (w - 2 * pad)
  const getY = (v: number) =>
    minV === maxV ? h / 2 : pad + ((maxV - v) / vRange) * (h - 2 * pad)

  const hollow = priced
    .filter((p) => p.reduced)
    .map((p) => ({ x: getX(p.t), y: getY(p.v) }))
  const groups = new Map<string, Map<number, number[]>>()
  for (const p of priced) {
    if (p.reduced) continue
    let g = groups.get(p.key)
    if (!g) {
      g = new Map()
      groups.set(p.key, g)
    }
    const bucket = g.get(p.t)
    if (bucket) bucket.push(p.v)
    else g.set(p.t, [p.v])
  }

  const lineStores: StoreSeries[] = []
  const dots: { x: number; y: number }[] = []
  for (const g of groups.values()) {
    const ts = [...g.keys()].sort((a, b) => a - b)
    const vs = ts.map((t) => {
      const arr = g.get(t)!
      return arr.reduce((s, x) => s + x, 0) / arr.length
    })
    if (ts.length >= 2 && ts[ts.length - 1] > ts[0]) {
      lineStores.push({ first: ts[0], last: ts[ts.length - 1], ts, vs })
    } else {
      for (let i = 0; i < ts.length; i++)
        dots.push({ x: getX(ts[i]), y: getY(vs[i]) })
    }
  }

  const valueAt = (s: StoreSeries, t: number): number | null => {
    if (t < s.first || t > s.last) return null
    for (let i = 1; i < s.ts.length; i++) {
      if (t <= s.ts[i]) {
        const t0 = s.ts[i - 1]
        const t1 = s.ts[i]
        if (t1 === t0) return s.vs[i]
        return s.vs[i - 1] + ((s.vs[i] - s.vs[i - 1]) * (t - t0)) / (t1 - t0)
      }
    }
    return s.vs[s.vs.length - 1]
  }

  const vertexTs = [...new Set(lineStores.flatMap((s) => s.ts))].sort(
    (a, b) => a - b,
  )
  const crossingTs: number[] = []
  for (let i = 1; i < vertexTs.length; i++) {
    const a = vertexTs[i - 1]
    const b = vertexTs[i]
    const spanning = lineStores.filter((s) => s.first <= a && s.last >= b)
    for (let j = 0; j < spanning.length; j++) {
      for (let k = j + 1; k < spanning.length; k++) {
        const da = valueAt(spanning[j], a)! - valueAt(spanning[k], a)!
        const db = valueAt(spanning[j], b)! - valueAt(spanning[k], b)!
        if (da * db < 0) crossingTs.push(a + ((b - a) * da) / (da - db))
      }
    }
  }
  const sampleTs = [...vertexTs, ...crossingTs].sort((a, b) => a - b)
  const samples = sampleTs.map((t) => {
    const vals: number[] = []
    for (const s of lineStores) {
      const v = valueAt(s, t)
      if (v !== null) vals.push(v)
    }
    return {
      t,
      lo: Math.min(...vals),
      hi: Math.max(...vals),
      avg: vals.reduce((a, b) => a + b, 0) / vals.length,
    }
  })

  const runs: (typeof samples)[] = []
  let run: typeof samples = []
  for (let i = 0; i < samples.length; i++) {
    const connected =
      run.length > 0 &&
      lineStores.some(
        (s) => s.first <= samples[i - 1].t && s.last >= samples[i].t,
      )
    if (connected) {
      run.push(samples[i])
    } else {
      if (run.length) runs.push(run)
      run = [samples[i]]
    }
  }
  if (run.length) runs.push(run)

  const bandPaths: string[] = []
  const avgSegments: string[] = []
  let hasWidth = false
  const pt = (x: number, y: number) => `${x.toFixed(1)},${y.toFixed(1)}`
  for (const r of runs) {
    avgSegments.push(
      r
        .map((s, j) => `${j === 0 ? 'M' : 'L'}${pt(getX(s.t), getY(s.avg))}`)
        .join(' '),
    )
    if (r.length >= 2 && r.some((s) => s.hi > s.lo)) {
      hasWidth = true
      const top = r
        .map((s, j) => `${j === 0 ? 'M' : 'L'}${pt(getX(s.t), getY(s.hi))}`)
        .join(' ')
      const bottom = [...r]
        .reverse()
        .map((s) => `L${pt(getX(s.t), getY(s.lo))}`)
        .join(' ')
      bandPaths.push(`${top} ${bottom} Z`)
    }
  }

  return {
    bandPaths,
    avgPathD: avgSegments.join(' '),
    dots,
    hollow,
    hasWidth,
    validCount,
  }
}

interface PriceBandProps {
  records: ChartEntry[]
  width?: number
  height?: number
  pad?: number
  strokeWidth?: number
  className?: string
}

export function PriceBand({
  records,
  width = 120,
  height = 42,
  pad = 6,
  strokeWidth = 1.5,
  className = 'phs__sparkline',
}: PriceBandProps) {
  const { bandPaths, avgPathD, dots, hollow, validCount } = bandGeometry(
    records,
    width,
    height,
    pad,
  )

  if (validCount === 0) return null

  return (
    <svg className={className} viewBox={`0 0 ${width} ${height}`}>
      {bandPaths.map((d, i) => (
        <path
          key={i}
          d={d}
          fill="var(--color-primary-bg, rgba(10,132,255,0.15))"
        />
      ))}
      {avgPathD && (
        <path
          d={avgPathD}
          stroke="var(--color-primary, #0a84ff)"
          strokeWidth={strokeWidth}
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
      {dots.map((d, i) => (
        <circle
          key={i}
          cx={d.x.toFixed(1)}
          cy={d.y.toFixed(1)}
          r="2"
          fill="var(--color-primary, #0a84ff)"
        />
      ))}
      {hollow.map((p, i) => (
        <HollowPoint key={`h${i}`} x={p.x} y={p.y} />
      ))}
    </svg>
  )
}
