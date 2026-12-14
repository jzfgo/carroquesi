import { ChevronDown, Pencil, Stamp } from 'lucide-react'
import { useEffect, useState } from 'react'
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

export function TripCard({
  trip,
  defaultExpanded = false,
  loadItems,
  onRebuy,
  onOpenLine,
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

  const [prevTrip, setPrevTrip] = useState(trip)
  if (trip !== prevTrip) {
    setPrevTrip(trip)
    setLines(trip.items ?? null)
  }

  useEffect(() => {
    if (search || emptyClosed || !expanded || lines !== null) return
    let cancelled = false
    loadItems(trip.id)
      .then((items) => {
        if (!cancelled) setLines(items)
      })
      .catch(() => {
        if (!cancelled) setLines([])
      })
    return () => {
      cancelled = true
    }
  }, [search, emptyClosed, expanded, lines, loadItems, trip.id])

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
  const shownLines = search ? matchingLines : lines

  if (search && matchingLines.length === 0) return null

  return (
    <article
      className={`paper paper--settled trip-card${proto ? ' trip-card--proto' : ''}${
        isExpanded ? ' trip-card--open' : ''
      }${search ? ' trip-card--search' : ''}${
        showThumb && !search ? ' trip-card--thumbed' : ''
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
            onClick={() => setExpanded((e) => !e)}
          >
            {titles(ticketLine)}
            <span className="trip-card__meta">
              {!proto && trip.total != null && (
                <span className="trip-card__total">
                  {formatAmount(trip.total)}
                </span>
              )}
              {proto && !expanded && trip.items_total != null && (
                <span className="trip-card__total trip-card__total--provisional">
                  ≈ {formatAmount(trip.items_total)}
                </span>
              )}
              {proto && !expanded && (
                <span className="trip-card__seal-mark" aria-label="Sin cerrar">
                  <Stamp size={13} strokeWidth={1.8} aria-hidden />
                </span>
              )}
              {!expanded && (
                <ChevronDown
                  size={14}
                  strokeWidth={1.8}
                  className="trip-card__chevron"
                  aria-hidden
                />
              )}
            </span>
          </button>
          {closedRecord && expanded && correct}
          {proto && expanded && (
            <button
              type="button"
              className="trip-card__seal talon__seal"
              onClick={() =>
                onCloseTrip?.(trip.id, tripDateInput(trip.opened_at))
              }
            >
              <span className="stamp">Cerrar compra</span>
            </button>
          )}
        </div>
      )}

      {isExpanded && shownLines != null && shownLines.length > 0 && (
        <div className="trip-card__lines">
          {shownLines.map((item) => (
            <ItemCard
              key={item.id}
              item={item}
              onTogglePurchased={noop}
              onOpenActions={(id) => onOpenLine?.(id)}
              onClone={onRebuy ? (id) => onRebuy(trip.id, id) : undefined}
            />
          ))}
        </div>
      )}
      {!search && !emptyClosed && expanded && lines == null && (
        <div className="trip-card__loading" aria-hidden />
      )}
      {viewer && (
        <ReceiptFileViewer {...viewer} onClose={() => setViewer(null)} />
      )}
    </article>
  )
}
