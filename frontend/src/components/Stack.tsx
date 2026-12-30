import { ChevronRight, Receipt } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { TripStack } from '../hooks/useStack'
import type { ListItem, PurchaseSummary } from '../types'
import type { ReceiptScanTarget } from './ReceiptScanSheet'
import './Stack.css'
import { TripCard } from './TripCard'

interface Props {
  stack: TripStack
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
  onSaveTicket?: () => void
  receiptScan?: boolean
  onScanReceipt?: (target: ReceiptScanTarget) => void
  onReceiptError?: () => void
  onCorrect?: (trip: PurchaseSummary) => void
}

const VISIBLE = 10
const STEP = 20

export function Stack({
  stack,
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
  onSaveTicket,
  receiptScan = false,
  onScanReceipt,
  onReceiptError,
  onCorrect,
}: Props) {
  const {
    trips,
    searchQuery,
    searchResults,
    loadReceiptFileUrl,
    loadReceiptThumbUrl,
  } = stack
  const total = trips.length
  const [archive, setArchive] = useState<{
    painted: number
    total: number
  } | null>(null)
  if (archive && archive.total !== total) {
    const added = Math.max(0, total - archive.total)
    setArchive({ painted: archive.painted + added, total })
  }
  const painted = archive?.painted ?? VISIBLE
  const hasMore = painted < total
  const isSearching = searchQuery !== ''
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!archive || !hasMore || isSearching) return
    const el = sentinelRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      setArchive({ ...archive, painted: archive.painted + STEP })
    })
    io.observe(el)
    return () => io.disconnect()
  }, [archive, hasMore, isSearching])

  if (isSearching) {
    return (
      <section className="stack" aria-label="Resultados">
        {searchResults.map((r) => (
          <TripCard
            key={r.trip.id}
            trip={r.trip}
            matchingLines={r.lines}
            onRebuy={onRebuy}
            onOpenLine={onOpenLine}
            onOpenLineMenu={onOpenLineMenu}
            onDeleteLine={onDeleteLine}
            pendingDeleteIds={pendingDeleteIds}
            collapsingDeleteIds={collapsingDeleteIds}
            committingDeleteIds={committingDeleteIds}
            onUndoDeleteLine={onUndoDeleteLine}
            focusUndoId={focusUndoId}
            onUndoFocused={onUndoFocused}
          />
        ))}
      </section>
    )
  }

  const cardProps = {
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
    receiptScan,
    onScanReceipt,
    onReceiptError,
    onCorrect,
    loadReceiptFileUrl,
    loadReceiptThumbUrl,
  }

  const saveDoor = (
    <button
      type="button"
      className="stack__door stack__door--action"
      onClick={() => onSaveTicket?.()}
    >
      <Receipt
        className="stack__door-icon"
        size={20}
        strokeWidth={1.8}
        aria-hidden
      />
      <span className="stack__door-text">
        <span className="stack__door-label">Guardar un ticket</span>
        <span className="stack__door-sub">
          De una compra que no apuntaste aquí
        </span>
      </span>
    </button>
  )

  if (total === 0) return <section className="stack">{saveDoor}</section>

  const showArchiveDoor = !archive && hasMore

  return (
    <section className="stack" aria-label="Compras">
      {trips.slice(0, painted).map((trip, index) => (
        <TripCard
          key={trip.id}
          trip={trip}
          defaultExpanded={index < VISIBLE}
          {...cardProps}
        />
      ))}
      {archive && hasMore && (
        <div ref={sentinelRef} className="stack__sentinel" aria-hidden />
      )}

      {showArchiveDoor && (
        <button
          type="button"
          className="stack__door stack__door--nav"
          onClick={() => setArchive({ painted: VISIBLE + STEP, total })}
        >
          <span className="stack__door-label stack__door-label--nav">
            Compras anteriores
          </span>
          <span className="stack__door-meta">
            <span className="stack__door-count">{total - painted}</span>
            <ChevronRight size={15} strokeWidth={1.8} aria-hidden />
          </span>
        </button>
      )}

      {saveDoor}
    </section>
  )
}
