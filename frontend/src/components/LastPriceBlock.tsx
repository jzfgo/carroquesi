import { ChevronRight, Plus, Tag } from 'lucide-react'
import { useState } from 'react'
import { formatLocalDate } from '../lib/chartDate'
import { formatAmount, formatUnitPrice, savedPercent } from '../lib/formatPrice'
import { type PackFormat, tripDateInput, unitPrice } from '../lib/itemCost'
import { formatPack, hasSize } from '../lib/packFormat'
import {
  buildChart,
  CHART_RANGES,
  type ChartBox,
  firstRange,
} from '../lib/priceChart'
import { readPurchases } from '../lib/priceHistory'
import type {
  ListItem,
  PriceHistoryEntry,
  PriceHistoryResponse,
} from '../types'

const BOX: ChartBox = {
  width: 120,
  top: 5,
  height: 32,
  inset: 4,
  dotInset: 4,
  tick: 2,
  bend: 12,
}

const BASIS_UNIT = { kg: 'kg', l: 'L', ud: 'ud', unit: 'ud' } as const
const BASIS_NAME = {
  kg: 'kilo',
  l: 'litro',
  ud: 'unidad',
  unit: 'unidad',
} as const

interface LatestPrice {
  who: string | null
  amount: number
  pricePer: 'KILOGRAM' | null
  store: string | null
  purchasedAt: string | null
  before: number | null
  pack: PackFormat | null
}

function latestOf(
  entries: PriceHistoryEntry[],
  who: (entry: PriceHistoryEntry) => string | null,
): LatestPrice | null {
  const entry = readPurchases(entries).purchases.find(
    (p) => p.entry.amount !== null,
  )?.entry
  if (!entry || entry.amount === null) return null
  return {
    who: who(entry),
    amount: entry.amount,
    pricePer: entry.price_per,
    store: entry.store,
    purchasedAt: entry.purchased_at,
    before: entry.price_before,
    pack: entry.pack,
  }
}

function linePrice(item: ListItem): LatestPrice | null {
  if (item.price == null) return null
  return {
    who: null,
    amount: item.price,
    pricePer: item.price_per,
    store: item.price_store ?? item.stores[0] ?? null,
    purchasedAt: item.purchased_at,
    before: item.price_before ?? null,
    pack: item.pack ?? null,
  }
}

function CategoryChart({ entries }: { entries: PriceHistoryEntry[] }) {
  const [today] = useState(() => tripDateInput(new Date().toISOString()))
  const { purchases } = readPurchases(entries)
  const range = firstRange(purchases, today)
  const chart = buildChart(purchases, () => '', range, today, BOX)
  if (!chart) return null
  const { lines, gaps, bands, dots } = chart.series[0]
  const period = CHART_RANGES.find((r) => r.value === range)!.label
  return (
    <svg
      className="ficha__last-curve"
      viewBox="0 0 120 42"
      role="img"
      aria-label={`Precio medio en ${period}, con su mínimo y su máximo`}
    >
      {bands.map((d, i) => (
        <path key={`b${i}`} className="ficha__curve-band" d={d} />
      ))}
      {gaps.map((d, i) => (
        <path key={`g${i}`} className="ficha__curve-gap" d={d} />
      ))}
      {lines.map((d, i) => (
        <path key={`l${i}`} className="ficha__curve-line" d={d} />
      ))}
      {dots.map(({ x, y }, i) => (
        <circle
          key={`d${i}`}
          className="ficha__curve-dot"
          cx={x.toFixed(1)}
          cy={y.toFixed(1)}
          r="2.5"
        />
      ))}
    </svg>
  )
}

export function LastPriceBlock({
  history,
  item,
  displayStore,
  onOpen,
  onLogPrice,
}: {
  history: PriceHistoryResponse | null
  item: ListItem
  displayStore: (raw: string) => string
  onOpen: () => void
  onLogPrice?: () => void
}) {
  const entries = history?.entries ?? []
  const latest =
    latestOf(
      entries.filter((e) => e.own),
      () => null,
    ) ??
    linePrice(item) ??
    latestOf(entries, (e) => e.brand?.trim() || e.name)
  const logRow = onLogPrice && (
    <button type="button" className="ficha__log-row" onClick={onLogPrice}>
      <span>Registrar un precio</span>
      <Plus size={16} />
    </button>
  )
  if (!latest) return logRow

  const pack = latest.pricePer === 'KILOGRAM' ? null : latest.pack
  const shelf = hasSize(pack)
    ? unitPrice(latest.amount, null, null, pack)
    : null
  const headline = shelf ? shelf.value : latest.amount
  const basis = shelf?.basis ?? (latest.pricePer === 'KILOGRAM' ? 'kg' : 'unit')
  const sub = [
    pack ? formatPack(pack) : null,
    latest.store ? displayStore(latest.store) : null,
    latest.purchasedAt ? formatLocalDate(latest.purchasedAt) : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const body = (
    <>
      <span className="ficha__last-figures">
        <span className="ficha__eyebrow">Último precio</span>
        <span className="ficha__last-amount">
          {formatAmount(headline)}
          <span className="ficha__last-unit">/{BASIS_UNIT[basis]}</span>
        </span>
        {latest.who && <span className="ficha__last-sub">{latest.who}</span>}
        {sub && <span className="ficha__last-sub">{sub}</span>}
        {latest.before != null && latest.before > latest.amount && (
          <span className="ficha__before">
            <Tag size={13} strokeWidth={2.2} aria-hidden />
            <span>
              Antes{' '}
              <span className="ficha__before-figure">
                {formatUnitPrice(latest.before, latest.pricePer)}
              </span>{' '}
              · {savedPercent(latest.before, latest.amount)} % menos
            </span>
          </span>
        )}
      </span>
      {entries.length > 0 && <CategoryChart entries={entries} />}
    </>
  )
  const target = history?.category
    ? `de la categoría ${history.category.name}`
    : `de ${item.name}`

  return (
    <>
      {entries.length > 0 ? (
        <button
          type="button"
          className="ficha__last"
          aria-label={`Último precio, ${formatAmount(headline)} por ${BASIS_NAME[basis]}${latest.who ? `, ${latest.who}` : ''}. Ver el historial ${target}`}
          onClick={onOpen}
        >
          {body}
          <ChevronRight size={14} className="ficha__last-chevron" aria-hidden />
        </button>
      ) : (
        <div className="ficha__last">{body}</div>
      )}
      {logRow}
    </>
  )
}
