import { ChevronRight, Receipt } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { useStack } from '../hooks/useStack'
import { searchPurchases } from '../lib/api'
import type { ListItem, PurchaseSearchTrip, PurchaseSummary } from '../types'
import type { ReceiptScanTarget } from './ReceiptScanSheet'
import './Stack.css'
import { TripCard } from './TripCard'

export interface StackHandle {
  refetch: () => Promise<void>
}

interface Props {
  listId: string
  getToken: () => Promise<string>
  ref?: React.Ref<StackHandle>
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
  query?: string
  searching?: boolean
  onSearchResults?: (hits: number | null) => void
  receiptScan?: boolean
  onScanReceipt?: (target: ReceiptScanTarget) => void
  onReceiptError?: () => void
  onCorrect?: (trip: PurchaseSummary) => void
}

const VISIBLE = 10

export function Stack({
  listId,
  getToken,
  ref,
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
  query = '',
  searching = false,
  onSearchResults,
  receiptScan = false,
  onScanReceipt,
  onReceiptError,
  onCorrect,
}: Props) {
  const {
    trips,
    total,
    loading,
    hasMore,
    loadMore,
    refetch,
    loadItems,
    loadReceiptScans,
    loadReceiptFileUrl,
    loadReceiptThumbUrl,
  } = useStack(listId, getToken)
  const [unfolded, setUnfolded] = useState(false)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const trimmed = query.trim()
  const searchActive = searching && trimmed !== ''
  const [searchResults, setSearchResults] = useState<PurchaseSearchTrip[]>([])
  const refetchAll = useCallback(async () => {
    if (searchActive) {
      await searchPurchases(getToken, listId, trimmed)
        .then((r) => {
          setSearchResults(r.results)
          onSearchResults?.(r.results.length)
        })
        .catch(() => {})
    }
    await refetch()
  }, [searchActive, getToken, listId, trimmed, onSearchResults, refetch])
  useImperativeHandle(ref, () => ({ refetch: refetchAll }), [refetchAll])
  useEffect(() => {
    if (!searchActive) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale results when leaving search
      setSearchResults([])
      onSearchResults?.(null)
      return
    }
    let cancelled = false
    onSearchResults?.(null)
    const id = setTimeout(() => {
      void searchPurchases(getToken, listId, trimmed)
        .then((r) => {
          if (!cancelled) {
            setSearchResults(r.results)
            onSearchResults?.(r.results.length)
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSearchResults([])
            onSearchResults?.(0)
          }
        })
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [searchActive, trimmed, getToken, listId, onSearchResults])

  useEffect(() => {
    if (!unfolded || !hasMore) return
    const el = sentinelRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMore()
    })
    io.observe(el)
    return () => io.disconnect()
  }, [unfolded, hasMore, loadMore, trips.length])

  if (searchActive) {
    return (
      <section className="stack" aria-label="Resultados">
        {searchResults.map((r) => (
          <TripCard
            key={r.trip.id}
            trip={r.trip}
            matchingLines={r.lines}
            loadItems={loadItems}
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
    receiptScan,
    onScanReceipt,
    onReceiptError,
    onCorrect,
    loadReceiptScans,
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

  if (loading) return null
  if (trips.length === 0) return <section className="stack">{saveDoor}</section>

  const visible = trips.slice(0, VISIBLE)
  const rest = trips.slice(VISIBLE)
  const behind = total - visible.length
  const showArchiveDoor = !unfolded && behind > 0

  return (
    <section className="stack" aria-label="Compras">
      {visible.map((trip) => (
        <TripCard key={trip.id} trip={trip} defaultExpanded {...cardProps} />
      ))}
      {unfolded &&
        rest.map((trip) => (
          <TripCard key={trip.id} trip={trip} {...cardProps} />
        ))}
      {unfolded && hasMore && (
        <div ref={sentinelRef} className="stack__sentinel" aria-hidden />
      )}

      {showArchiveDoor && (
        <button
          type="button"
          className="stack__door stack__door--nav"
          onClick={() => setUnfolded(true)}
        >
          <span className="stack__door-label stack__door-label--nav">
            Compras anteriores
          </span>
          <span className="stack__door-meta">
            <span className="stack__door-count">{behind}</span>
            <ChevronRight size={15} strokeWidth={1.8} aria-hidden />
          </span>
        </button>
      )}

      {saveDoor}
    </section>
  )
}
