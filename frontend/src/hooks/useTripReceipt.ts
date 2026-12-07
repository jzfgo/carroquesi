import { useEffect, useState } from 'react'
import type { ReceiptScanSummary, ReceiptThumbUrlResult } from '../types'

export type TripReceiptState =
  | { status: 'off' }
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'image'; scanId: string; thumbUrl: string | null }
  | { status: 'pdf'; scanId: string; pages: number | null }

const OFF: TripReceiptState = { status: 'off' }
const LOADING: TripReceiptState = { status: 'loading' }
const EMPTY: TripReceiptState = { status: 'empty' }

export function useTripReceipt(
  purchaseId: string,
  hasReceipt: boolean,
  enabled: boolean,
  loadReceiptScans?: (purchaseId: string) => Promise<ReceiptScanSummary[]>,
  loadReceiptThumbUrl?: (scanId: string) => Promise<ReceiptThumbUrlResult>,
): TripReceiptState {
  const [fetched, setFetched] = useState<TripReceiptState | null>(null)

  useEffect(() => {
    if (!enabled || !hasReceipt || !loadReceiptScans) return
    let cancelled = false
    loadReceiptScans(purchaseId)
      .then((scans) => {
        if (cancelled) return
        const scan = [...scans].reverse().find((s) => s.has_file)
        if (!scan) {
          setFetched(EMPTY)
          return
        }
        if (scan.file_content_type === 'application/pdf') {
          setFetched({
            status: 'pdf',
            scanId: scan.id,
            pages: scan.file_pages,
          })
          return
        }
        setFetched({ status: 'image', scanId: scan.id, thumbUrl: null })
        loadReceiptThumbUrl?.(scan.id)
          .then((r) => {
            if (!cancelled) {
              setFetched({ status: 'image', scanId: scan.id, thumbUrl: r.url })
            }
          })
          .catch(() => undefined)
      })
      .catch(() => {
        if (!cancelled) setFetched(EMPTY)
      })
    return () => {
      cancelled = true
    }
  }, [enabled, hasReceipt, purchaseId, loadReceiptScans, loadReceiptThumbUrl])

  if (!enabled) return OFF
  if (!hasReceipt) return EMPTY
  return fetched ?? LOADING
}
