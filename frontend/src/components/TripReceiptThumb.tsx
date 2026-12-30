import { Camera, Receipt } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { PurchaseReceipt, ReceiptThumbUrlResult } from '../types'

interface Props {
  receipt: PurchaseReceipt | null
  loadThumbUrl?: (scanId: string) => Promise<ReceiptThumbUrlResult>
  onView: () => void
  onScan: () => void
}

const NEAR_SCREEN = '200px'

export function TripReceiptThumb({
  receipt,
  loadThumbUrl,
  onView,
  onScan,
}: Props) {
  const boxRef = useRef<HTMLButtonElement>(null)
  const [thumbUrl, setThumbUrl] = useState<string | null>(null)
  const isPdf = receipt?.content_type === 'application/pdf'
  const imageScanId = receipt && !isPdf ? receipt.scan_id : null

  useEffect(() => {
    const box = boxRef.current
    if (!box || imageScanId === null || !loadThumbUrl) return
    let cancelled = false
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        io.disconnect()
        loadThumbUrl(imageScanId)
          .then((r) => {
            if (!cancelled) setThumbUrl(r.url)
          })
          .catch(() => undefined)
      },
      { rootMargin: NEAR_SCREEN },
    )
    io.observe(box)
    return () => {
      cancelled = true
      io.disconnect()
    }
  }, [imageScanId, loadThumbUrl])

  if (!receipt) {
    return (
      <button
        type="button"
        className="trip-thumb trip-thumb--empty"
        onClick={onScan}
        aria-label="Escanear el ticket"
      >
        <Camera size={15} strokeWidth={1.8} aria-hidden />
      </button>
    )
  }

  return (
    <button
      ref={boxRef}
      type="button"
      className="trip-thumb trip-thumb--solid"
      onClick={onView}
      aria-label="Ver el ticket"
    >
      {thumbUrl !== null ? (
        <img
          className="trip-thumb__img"
          src={thumbUrl}
          alt=""
          onError={() => setThumbUrl(null)}
        />
      ) : (
        <Receipt size={16} strokeWidth={1.8} aria-hidden />
      )}
      {isPdf && receipt.pages !== null && (
        <span className="trip-thumb__pages">{receipt.pages}</span>
      )}
    </button>
  )
}
