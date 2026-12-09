import { Camera, Receipt } from 'lucide-react'
import { useState } from 'react'
import type { TripReceiptState } from '../hooks/useTripReceipt'

interface Props {
  state: Exclude<TripReceiptState, { status: 'off' }>
  onView: () => void
  onScan: () => void
}

export function TripReceiptThumb({ state, onView, onScan }: Props) {
  const [broken, setBroken] = useState(false)

  if (state.status === 'empty') {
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

  const miniature =
    state.status === 'image' && state.thumbUrl != null && !broken
  return (
    <button
      type="button"
      className="trip-thumb trip-thumb--solid"
      onClick={onView}
      disabled={state.status === 'loading'}
      aria-label="Ver el ticket"
    >
      {miniature ? (
        <img
          className="trip-thumb__img"
          src={state.thumbUrl ?? undefined}
          alt=""
          onError={() => setBroken(true)}
        />
      ) : state.status !== 'loading' ? (
        <Receipt size={16} strokeWidth={1.8} aria-hidden />
      ) : null}
      {state.status === 'pdf' && state.pages != null && (
        <span className="trip-thumb__pages">{state.pages}</span>
      )}
    </button>
  )
}
