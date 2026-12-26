import { ChevronDown, Pencil, Stamp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTripReceipt } from '../hooks/useTripReceipt'
import { formatAmount } from '../lib/formatPrice'
import { tripDateInput, tripDateLabel } from '../lib/itemCost'
import type {
  ListItem,
  PurchaseSummary,
  ReceiptFileUrlResult,
  ReceiptScanSummary,
  ReceiptThumbUrlResult,
} from '../types'
import { ItemCard } from './ItemCard'
import { ReceiptFileViewer } from './ReceiptFileViewer'
import type { ReceiptScanTarget } from './ReceiptScanSheet'
import './TripCard.css'
import { TripReceiptThumb } from './TripReceiptThumb'

interface Props {
  trip: PurchaseSummary
  defaultExpanded?: boolean
  loadItems: (purchaseId: string) => Promise<ListItem[]>
  onRebuy?: (purchaseId: string, itemId: string) => void
  onOpenLine?: (itemId: string) => void
  onOpenLineMenu?: (purchaseId: string, item: ListItem) => void
  onDeleteLine?: (item: ListItem) => void
  pendingDeleteIds?: ReadonlySet<string>
  collapsingDeleteIds?: ReadonlySet<string>
  committingDeleteIds?: ReadonlySet<string>
  onUndoDeleteLine?: (itemId: string) => void
  focusUndoId?: string | null
  onUndoFocused?: () => void
  onCloseTrip?: (purchaseId: string, initialDate?: string) => void
  matchingLines?: ListItem[]
  receiptScan?: boolean
  loadReceiptScans?: (purchaseId: string) => Promise<ReceiptScanSummary[]>
  loadReceiptFileUrl?: (scanId: string) => Promise<ReceiptFileUrlResult>
  loadReceiptThumbUrl?: (scanId: string) => Promise<ReceiptThumbUrlResult>
  onScanReceipt?: (target: ReceiptScanTarget) => void
  onReceiptError?: () => void
  onCorrect?: (trip: PurchaseSummary) => void
}

const noop = () => {}

type Motion = 'opening' | 'closing' | null

const MOTION_FALLBACK_MS = 1000

function transitionsEnd(el: HTMLElement): Promise<unknown> {
  if (typeof el.getAnimations !== 'function') return Promise.resolve()
  const running = el
    .getAnimations({ subtree: true })
    .filter((a) => a instanceof CSSTransition)
  return Promise.allSettled(running.map((a) => a.finished))
}

export function TripCard({
  trip,
  defaultExpanded = false,
  loadItems,
  onRebuy,
  onOpenLine,
  onOpenLineMenu,
  onDeleteLine,
  pendingDeleteIds,
  collapsingDeleteIds,
  committingDeleteIds,
  onUndoDeleteLine,
  focusUndoId,
  onUndoFocused,
  onCloseTrip,
  matchingLines,
  receiptScan = false,
  loadReceiptScans,
  loadReceiptFileUrl,
  loadReceiptThumbUrl,
  onScanReceipt,
  onReceiptError,
  onCorrect,
}: Props) {
  const proto = trip.closed_at == null
  const search = matchingLines != null
  const emptyClosed = !proto && !search && trip.line_count === 0
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [lines, setLines] = useState<ListItem[] | null>(trip.items ?? null)
  const [linesStale, setLinesStale] = useState(trip.items == null)
  const [motion, setMotion] = useState<Motion>(null)
  const cardRef = useRef<HTMLElement>(null)

  const [prevTrip, setPrevTrip] = useState(trip)
  if (trip !== prevTrip) {
    setPrevTrip(trip)
    if (trip.items) setLines(trip.items)
    setLinesStale(trip.items == null)
  }

  useEffect(() => {
    if (search || emptyClosed || !expanded || !linesStale) return
    let cancelled = false
    loadItems(trip.id)
      .then((items) => {
        if (cancelled) return
        setLines(items)
        setLinesStale(false)
      })
      .catch(() => {
        if (cancelled) return
        setLines((prev) => prev ?? [])
        setLinesStale(false)
      })
    return () => {
      cancelled = true
    }
  }, [search, emptyClosed, expanded, linesStale, loadItems, trip])

  const awaitingLines = motion === 'opening' && !search && lines === null
  useEffect(() => {
    const card = cardRef.current
    if (motion === null || card == null) return
    let cancelled = false
    const settle = () => {
      if (!cancelled) setMotion(null)
    }
    const fallback = window.setTimeout(settle, MOTION_FALLBACK_MS)
    if (!awaitingLines) void transitionsEnd(card).then(settle)
    return () => {
      cancelled = true
      window.clearTimeout(fallback)
    }
  }, [motion, awaitingLines])

  const toggle = () => {
    setMotion(expanded ? 'closing' : 'opening')
    setExpanded(!expanded)
  }
  const showFolded = !expanded || motion === 'opening'
  const showOpen = expanded || motion === 'closing'
  const leaving = motion === 'closing'

  const store = trip.store ?? 'Sin tienda'
  const date = tripDateLabel(trip.opened_at, proto)

  const closedRecord = !proto && !search
  const receipt = useTripReceipt(
    trip.id,
    trip.has_receipt,
    closedRecord,
    loadReceiptScans,
    loadReceiptThumbUrl,
  )
  const showThumb =
    receipt.status !== 'off' && (receipt.status !== 'empty' || receiptScan)
  const ticketLine =
    receipt.status === 'empty'
      ? receiptScan
        ? 'Sin ticket · escanéalo'
        : null
      : receipt.status === 'image' || receipt.status === 'pdf'
        ? 'Ticket guardado'
        : null
  const [viewer, setViewer] = useState<{
    url: string
    contentType: string
    pages: number | null
  } | null>(null)
  const openViewer = () => {
    if (receipt.status !== 'image' && receipt.status !== 'pdf') return
    loadReceiptFileUrl?.(receipt.scanId)
      .then((r) =>
        setViewer({ url: r.url, contentType: r.content_type, pages: r.pages }),
      )
      .catch(() => onReceiptError?.())
  }
  const thumb = showThumb && (
    <TripReceiptThumb
      state={receipt}
      onScan={() =>
        onScanReceipt?.({
          purchaseId: trip.id,
          store: trip.store,
          date: tripDateInput(trip.opened_at),
          total: trip.total,
        })
      }
      onView={openViewer}
    />
  )
  const correct = onCorrect && (
    <button
      type="button"
      className="trip-card__correct"
      inert={leaving}
      aria-label="Corregir la compra"
      onClick={() => onCorrect(trip)}
    >
      <Pencil size={14} strokeWidth={1.8} aria-hidden />
    </button>
  )
  const titles = (sub: string | null) => (
    <span className="trip-card__titles">
      <span className="trip-card__label">
        {store} · {date}
      </span>
      {sub != null && <span className="trip-card__ticket-line">{sub}</span>}
    </span>
  )

  const isExpanded = !emptyClosed && (search || expanded)
  const showLines = isExpanded || (!emptyClosed && motion === 'closing')
  const rawLines = search ? matchingLines : lines
  const cardCollapsing =
    (proto || search) &&
    rawLines != null &&
    rawLines.length > 0 &&
    rawLines.every(
      (item) =>
        (collapsingDeleteIds?.has(item.id) ?? false) ||
        (committingDeleteIds?.has(item.id) ?? false),
    )
  const shownLines =
    rawLines && committingDeleteIds && committingDeleteIds.size > 0
      ? rawLines.filter((item) => !committingDeleteIds.has(item.id))
      : rawLines

  if (search && matchingLines.length === 0) return null

  return (
    <div
      className={`trip-card-wrap${cardCollapsing ? ' trip-card-wrap--collapsing' : ''}`}
      aria-hidden={cardCollapsing || undefined}
    >
      <div className="trip-card-wrap__inner">
        <article
          ref={cardRef}
          inert={cardCollapsing}
          className={`paper paper--settled trip-card${proto ? ' trip-card--proto' : ''}${
            isExpanded ? ' trip-card--open' : ''
          }${search ? ' trip-card--search' : ''}${
            motion ? ` trip-card--${motion}` : ''
          }`}
        >
          {search ? (
            <div className="trip-card__header">
              <div className="trip-card__header-static">
                <span className="trip-card__label">
                  {store} · {date}
                </span>
                <span className="trip-card__count">
                  {matchingLines.length} de {trip.line_count}
                </span>
              </div>
            </div>
          ) : emptyClosed ? (
            <div
              className={`trip-card__header${
                showThumb ? ' trip-card__header--thumbed' : ''
              }${correct ? ' trip-card__header--correctable' : ''}`}
            >
              {thumb}
              <div className="trip-card__header-static">
                {titles(ticketLine)}
                {trip.total != null && (
                  <span className="trip-card__total">
                    {formatAmount(trip.total)}
                  </span>
                )}
              </div>
              {correct}
            </div>
          ) : (
            <div
              className={`trip-card__header${
                showThumb ? ' trip-card__header--thumbed' : ''
              }${closedRecord && expanded && correct ? ' trip-card__header--correctable' : ''}`}
            >
              {thumb}
              <button
                type="button"
                className="trip-card__toggle"
                aria-expanded={expanded}
                onClick={toggle}
              >
                {titles(ticketLine)}
                <span className="trip-card__meta">
                  {!proto && trip.total != null && (
                    <span className="trip-card__total">
                      {formatAmount(trip.total)}
                    </span>
                  )}
                  {showFolded && (
                    <span
                      className="trip-card__folded"
                      inert={motion === 'opening'}
                    >
                      {proto && trip.items_total != null && (
                        <span className="trip-card__total trip-card__total--provisional">
                          ≈ {formatAmount(trip.items_total)}
                        </span>
                      )}
                      {proto && (
                        <span
                          className="trip-card__seal-mark"
                          aria-label="Sin cerrar"
                        >
                          <Stamp size={13} strokeWidth={1.8} aria-hidden />
                        </span>
                      )}
                      <ChevronDown
                        size={14}
                        strokeWidth={1.8}
                        className="trip-card__chevron"
                        aria-hidden
                      />
                    </span>
                  )}
                </span>
              </button>
              {closedRecord && showOpen && correct}
              {proto && showOpen && (
                <button
                  type="button"
                  className="trip-card__seal talon__seal"
                  inert={leaving}
                  onClick={() =>
                    onCloseTrip?.(trip.id, tripDateInput(trip.opened_at))
                  }
                >
                  <span className="stamp">Cerrar compra</span>
                </button>
              )}
            </div>
          )}

          {showLines && shownLines != null && shownLines.length > 0 && (
            <div className="trip-card__fold" inert={leaving}>
              <div className="trip-card__fold-inner">
                <div className="trip-card__lines">
                  {shownLines.map((item) => (
                    <ItemCard
                      key={item.id}
                      item={item}
                      onTogglePurchased={noop}
                      onOpenActions={(id) => onOpenLine?.(id)}
                      onOpenMenu={
                        onOpenLineMenu
                          ? () => onOpenLineMenu(trip.id, item)
                          : undefined
                      }
                      onDelete={
                        onDeleteLine ? () => onDeleteLine(item) : undefined
                      }
                      pendingDelete={pendingDeleteIds?.has(item.id) ?? false}
                      collapsingDelete={
                        collapsingDeleteIds?.has(item.id) ?? false
                      }
                      onUndoDelete={onUndoDeleteLine}
                      autoFocusUndo={focusUndoId === item.id}
                      onUndoFocused={onUndoFocused}
                      onClone={
                        onRebuy ? (id) => onRebuy(trip.id, id) : undefined
                      }
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
          {viewer && (
            <ReceiptFileViewer {...viewer} onClose={() => setViewer(null)} />
          )}
        </article>
      </div>
    </div>
  )
}
