import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { formatChartDate } from '../lib/chartDate'
import {
  formatBasisPrice,
  formatFigure,
  formatUnitPrice,
} from '../lib/formatPrice'
import { type PriceBasis, tripDateInput } from '../lib/itemCost'
import { formatPack } from '../lib/packFormat'
import {
  axisLabels,
  buildChart,
  CHART_RANGES,
  type ChartBox,
  firstRange,
  type PriceChart,
} from '../lib/priceChart'
import {
  brandOrder,
  foldKey,
  formatCounts,
  formatLabel,
  groupKey,
  groupPurchases,
  type HistoryView,
  type Purchase,
  type PurchaseGroup,
  readPurchases,
  seriesColor,
} from '../lib/priceHistory'
import type { PriceHistoryResponse } from '../types'
import { PillRadios } from './PillRadios'
import './PriceHistoryView.css'

const BOX: ChartBox = {
  width: 402,
  top: 8,
  height: 134,
  inset: 0,
  dotInset: 7,
  tick: 3,
  bend: 26,
}
const FEW = 4
const LAST_STAGGERED = 7
const BASIS_NAME: Record<PriceBasis, string> = {
  kg: 'kilo',
  l: 'litro',
  ud: 'unidad',
  unit: 'unidad',
}
const VIEWS: { value: HistoryView; label: string }[] = [
  { value: 'store', label: 'Por tienda' },
  { value: 'brand', label: 'Por marca' },
]
const FULL_MONTH = new Intl.DateTimeFormat('es-ES', {
  month: 'long',
  timeZone: 'UTC',
})

const countText = (n: number) => `${n} ${n === 1 ? 'compra' : 'compras'}`

function sinceText(purchases: Purchase[], today: string): string {
  const first = purchases.findLast((p) => p.day !== null)?.day
  if (!first) return ''
  const month = FULL_MONTH.format(new Date(`${first}T00:00:00Z`))
  const year = first.slice(0, 4)
  return ` desde ${month}${year === today.slice(0, 4) ? '' : ` de ${year}`}`
}

function FormatFilter({
  formats,
  chosen,
  onChange,
}: {
  formats: { name: string; count: number }[]
  chosen: ReadonlySet<string>
  onChange: (chosen: ReadonlySet<string>) => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function onClick(e: MouseEvent) {
      if (rootRef.current?.contains(e.target as Node)) return
      setOpen(false)
      if (e.detail === 0) return
      e.stopPropagation()
      e.preventDefault()
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  return (
    <div ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="phv__format"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>Formato</span>
        <b>
          {formatLabel(
            formats.map((f) => f.name),
            chosen,
          )}
        </b>
        <ChevronDown size={14} className="phv__format-chevron" aria-hidden />
      </button>
      {open && (
        <div className="phv__pop" role="group" aria-label="Formatos">
          {formats.map(({ name, count }) => {
            const on = chosen.has(name)
            return (
              <button
                key={name}
                type="button"
                role="checkbox"
                aria-checked={on}
                className="phv__option"
                onClick={() => {
                  const next = new Set(chosen)
                  if (on) next.delete(name)
                  else next.add(name)
                  onChange(next)
                }}
              >
                <span className="phv__box">
                  {on && <Check size={14} strokeWidth={3} aria-hidden />}
                </span>
                <span>{name}</span>
                <span className="phv__option-count">{countText(count)}</span>
              </button>
            )
          })}
          <button
            type="button"
            className="phv__option phv__option--all"
            onClick={() => {
              if (chosen.size > 0) onChange(new Set())
              setOpen(false)
              buttonRef.current?.focus()
            }}
          >
            Ver todos
          </button>
        </div>
      )}
    </div>
  )
}

function Chart({
  chart,
  label,
  color,
  open,
  bandsOnlyWhenOpen,
}: {
  chart: PriceChart | null
  label: string
  color: (key: string) => string
  open: string | null
  bandsOnlyWhenOpen: boolean
}) {
  const series = chart?.series ?? []
  const openLast = [...series].sort(
    (a, b) => Number(a.key === open) - Number(b.key === open),
  )
  return (
    <svg
      className="phv__chart"
      viewBox="0 0 402 150"
      role="img"
      aria-label={label}
    >
      <g className="phv__bands">
        {series.map(({ key, bands }) =>
          bands.map((d, i) => (
            <path
              key={`${key}-${i}`}
              className="phv__band"
              d={d}
              fill={color(key)}
              opacity={!bandsOnlyWhenOpen || key === open ? 1 : 0}
            />
          )),
        )}
      </g>
      {openLast.map(({ key, lines, gaps, dots }) => (
        <g key={key} data-series={key} stroke={color(key)} fill="none">
          {gaps.map((d, i) => (
            <path key={`g${i}`} className="phv__gap" d={d} />
          ))}
          {lines.map((d, i) => (
            <path
              key={`l${i}`}
              className={
                key === open ? 'phv__line phv__line--open' : 'phv__line'
              }
              d={d}
            />
          ))}
          {dots.map(({ x, y }, i) => (
            <circle
              key={`d${i}`}
              cx={x.toFixed(1)}
              cy={y.toFixed(1)}
              r="4"
              fill={color(key)}
              stroke="none"
            />
          ))}
        </g>
      ))}
    </svg>
  )
}

function purchasePrice(purchase: Purchase, basis: PriceBasis): string {
  const { amount, price_per } = purchase.entry
  if (amount === null) return 'sin precio'
  return purchase.value === null
    ? formatUnitPrice(amount, price_per)
    : formatBasisPrice(purchase.value, basis)
}

function Record({
  purchase,
  basis,
  details,
  delay,
  onOpen,
}: {
  purchase: Purchase
  basis: PriceBasis
  details: (string | null)[]
  delay: number
  onOpen: (() => void) | null
}) {
  const { entry, value, day } = purchase
  const pack = entry.price_per !== 'KILOGRAM' && entry.pack
  const line = [...details, pack ? formatPack(pack) : null].filter(Boolean)
  const figure = [
    'phv__record-figure',
    value === null ? 'phv__record-figure--left' : null,
    entry.reduced ? 'phv__record-figure--reduced' : null,
  ]
    .filter(Boolean)
    .join(' ')
  const body = (
    <>
      <span>
        <span className="phv__record-date">
          {day ? formatChartDate(day) : '—'}
        </span>
        {line.length > 0 && (
          <span className="phv__record-detail">{line.join(' · ')}</span>
        )}
      </span>
      <span className="phv__record-price">
        <span className="phv__record-line">
          {entry.reduced && (
            <span
              className="phv__hollow"
              role="img"
              aria-label="Precio bajado"
            />
          )}
          <span className={figure}>{purchasePrice(purchase, basis)}</span>
        </span>
        {value !== null &&
          entry.amount !== null &&
          basis !== 'unit' &&
          entry.price_per !== 'KILOGRAM' && (
            <span className="phv__record-sub">
              {formatUnitPrice(entry.amount, entry.price_per)}
            </span>
          )}
        {entry.price_before !== null && (
          <span className="phv__record-sub">
            antes {formatUnitPrice(entry.price_before, entry.price_per)}
          </span>
        )}
      </span>
    </>
  )
  return (
    <li
      className="phv__record"
      style={{ '--delay': `${delay}ms` } as React.CSSProperties}
    >
      {onOpen ? (
        <button
          type="button"
          className="phv__record-row"
          data-purchase={entry.item_id}
          onClick={onOpen}
        >
          {body}
          <ChevronRight size={14} className="phv__record-chevron" aria-hidden />
        </button>
      ) : (
        <div className="phv__record-row">{body}</div>
      )}
    </li>
  )
}

function Group({
  group,
  name,
  color,
  basis,
  open,
  all,
  delay,
  details,
  openPurchase,
  onToggle,
  onAll,
}: {
  group: PurchaseGroup
  name: string
  color: string | null
  basis: PriceBasis
  open: boolean
  all: boolean
  delay: number
  details: (purchase: Purchase) => (string | null)[]
  openPurchase: (itemId: string) => (() => void) | null
  onToggle: () => void
  onAll: (all: boolean) => void
}) {
  const { purchases, latest } = group
  const last = purchases[0].day
  const shown = open && all ? purchases : purchases.slice(0, FEW)
  return (
    <div
      className="phv__group"
      style={{ '--delay': `${delay}ms` } as React.CSSProperties}
    >
      <button
        type="button"
        className="phv__row"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="phv__lead">
          <span className="phv__lead-dot">
            {color && (
              <span className="phv__dot" style={{ background: color }} />
            )}
          </span>
          <span className="phv__lead-chevron">
            <ChevronRight size={14} className="phv__chevron" aria-hidden />
          </span>
        </span>
        <span>
          <span className="phv__name">{name}</span>
          <span className="phv__meta">
            {countText(purchases.length)}
            {last ? ` · última ${formatChartDate(last)}` : ''}
          </span>
        </span>
        <span
          className={
            latest?.value == null ? 'phv__price phv__price--left' : 'phv__price'
          }
        >
          {purchasePrice(latest ?? purchases[0], basis)}
        </span>
      </button>
      <div className={open ? 'phv__fold phv__fold--open' : 'phv__fold'}>
        <div inert={!open}>
          <div className="phv__records">
            <ul>
              {shown.map((purchase, i) => (
                <Record
                  key={purchase.entry.item_id}
                  purchase={purchase}
                  basis={basis}
                  details={details(purchase)}
                  delay={60 + Math.min(i, LAST_STAGGERED) * 35}
                  onOpen={openPurchase(purchase.entry.item_id)}
                />
              ))}
            </ul>
            {purchases.length > FEW && (
              <button
                type="button"
                className="phv__more"
                onClick={() => onAll(!all)}
              >
                {open && all ? 'Ver menos' : `Ver las ${purchases.length}`}
              </button>
            )}
            {shown.some((p) => p.entry.reduced) && (
              <p className="phv__reduced-note">
                <span className="phv__hollow" aria-hidden />
                Precio bajado: no cuenta para el gráfico.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Note({ dashed, children }: { dashed?: boolean; children: ReactNode }) {
  return (
    <p className="phv__note">
      {dashed && (
        <svg viewBox="0 0 20 4" width="20" height="4" aria-hidden>
          <path className="phv__gap" d="M1,2 H19" stroke="var(--ink-1)" />
        </svg>
      )}
      <span>{children}</span>
    </p>
  )
}

const scrollerOf = (root: HTMLElement | null) =>
  root?.closest('.modal-sheet__body')

function returnTarget(root: HTMLElement, itemId: string): HTMLElement | null {
  const purchase = [
    ...root.querySelectorAll<HTMLElement>('[data-purchase]'),
  ].find((row) => row.dataset.purchase === itemId)
  if (purchase && !purchase.closest('[inert]')) return purchase
  return (
    purchase?.closest('.phv__group')?.querySelector<HTMLElement>('.phv__row') ??
    root.querySelector<HTMLElement>('.phv__row[aria-expanded="true"]') ??
    root.querySelector<HTMLElement>('.phv__title')
  )
}

export function PriceHistoryView({
  history,
  productName,
  displayStore,
  openable,
  onOpenPurchase,
}: {
  history: PriceHistoryResponse
  productName: string
  displayStore: (raw: string) => string
  openable: ReadonlySet<string>
  onOpenPurchase: (itemId: string) => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const leftRef = useRef<{ itemId: string; scrollTop: number } | null>(null)
  const [today] = useState(() => tripDateInput(new Date().toISOString()))
  const { basis, purchases } = useMemo(
    () => readPurchases(history.entries),
    [history.entries],
  )
  const [pickedView, setPickedView] = useState<HistoryView>('store')
  const [range, setRange] = useState(() => firstRange(purchases, today))
  const [pickedFormats, setPickedFormats] = useState<ReadonlySet<string>>(
    new Set(),
  )
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  const brands = brandOrder(purchases)
  const hasBrands = brands.length >= 2
  const hasNames = new Set(purchases.map((p) => foldKey(p.entry.name))).size > 1
  const view = hasBrands ? pickedView : 'store'
  const formats = formatCounts(purchases)
  const chosen = new Set(
    formats.map((f) => f.name).filter((name) => pickedFormats.has(name)),
  )
  const order = view === 'store' ? history.store_order : brands
  const color = (key: string) => seriesColor(order, key)

  const listed =
    chosen.size === 0
      ? purchases
      : purchases.filter((p) => p.format !== null && chosen.has(p.format))
  const groups = groupPurchases(listed, view, displayStore)
  const chart = buildChart(listed, (p) => groupKey(p, view), range, today, BOX)
  const drawn = new Set(chart?.series.map((s) => s.key))
  const { step, gap } = CHART_RANGES.find((r) => r.value === range)!

  const unit = BASIS_NAME[basis]
  const [low, high] = chart
    ? [formatFigure(chart.min), formatBasisPrice(chart.max, basis)]
    : ['', '']
  const spread = !chart
    ? 'Sin precios en este periodo'
    : low === formatFigure(chart.max)
      ? `Siempre ${high}`
      : `Entre ${low} y ${high}`
  const chartLabel = `Precio medio ${step} por ${unit}, una línea por ${view === 'store' ? 'tienda' : 'marca'}. ${spread}`
  const listKey = `${view}|${[...chosen].sort().join('|')}`

  const details = ({ entry }: Purchase) => [
    hasNames ? entry.name : null,
    view === 'brand'
      ? entry.store
        ? displayStore(entry.store)
        : 'Sin tienda'
      : hasBrands
        ? entry.brand?.trim() || 'Sin marca'
        : null,
  ]

  function toggle(key: string | null) {
    setOpen(key)
    setAll(false)
  }

  function openPurchase(itemId: string) {
    if (!openable.has(itemId)) return null
    return () => {
      leftRef.current = {
        itemId,
        scrollTop: scrollerOf(rootRef.current)?.scrollTop ?? 0,
      }
      onOpenPurchase(itemId)
    }
  }

  useLayoutEffect(() => {
    const root = rootRef.current
    const left = leftRef.current
    if (!root || !left) return
    leftRef.current = null
    for (const animation of root.getAnimations({ subtree: true })) {
      animation.finish()
    }
    const scroller = scrollerOf(root)
    if (scroller) scroller.scrollTop = left.scrollTop
    returnTarget(root, left.itemId)?.focus({ preventScroll: true })
  }, [])

  return (
    <div ref={rootRef} className="phv">
      <div className="ficha__header">
        <h2 className="ficha__title phv__title" tabIndex={-1}>
          {history.category ? (
            <>
              <span className="phv__title-kind">Categoría:</span>{' '}
              {history.category.name}
            </>
          ) : (
            productName
          )}
        </h2>
        <div className="ficha__subtitle">
          {countText(purchases.length)}
          {sinceText(purchases, today)}
        </div>
      </div>
      {hasBrands && (
        <PillRadios
          className="pills--segmented phv__views"
          label="Agrupar por"
          options={VIEWS}
          value={view}
          onChange={(next) => {
            setPickedView(next)
            toggle(null)
          }}
        />
      )}
      <div className="phv__bar">
        {basis !== 'unit' && formats.length > 1 ? (
          <FormatFilter
            formats={formats}
            chosen={chosen}
            onChange={(next) => {
              setPickedFormats(next)
              setAll(false)
            }}
          />
        ) : (
          <span className="phv__bar-label">Precio medio {step}</span>
        )}
        <span>{spread}</span>
      </div>
      <div key={`${range}|${listKey}`} className="phv__draw">
        <Chart
          chart={chart}
          label={chartLabel}
          color={color}
          open={open}
          bandsOnlyWhenOpen={view === 'brand'}
        />
      </div>
      <div className="phv__axis" aria-hidden>
        {axisLabels(range, today).map(({ u, text }) => (
          <span
            key={u}
            style={u > 0 && u < 1 ? { left: `${u * 100}%` } : undefined}
          >
            {text}
          </span>
        ))}
      </div>
      <PillRadios
        className="phv__ranges"
        label="Periodo"
        options={CHART_RANGES}
        value={range}
        onChange={setRange}
      />
      {chart && <Note dashed>{gap}: se mantiene el último precio.</Note>}
      {basis === 'unit' && <Note>Por unidad, sin contar el tamaño.</Note>}
      <div key={listKey} className="phv__list">
        {groups.map((group, i) => (
          <Group
            key={group.key}
            group={group}
            name={group.name ?? (view === 'store' ? 'Sin tienda' : 'Sin marca')}
            color={drawn.has(group.key) ? color(group.key) : null}
            basis={basis}
            open={open === group.key}
            all={all}
            delay={80 + Math.min(i, LAST_STAGGERED) * 45}
            details={details}
            openPurchase={openPurchase}
            onToggle={() => toggle(open === group.key ? null : group.key)}
            onAll={setAll}
          />
        ))}
      </div>
    </div>
  )
}
