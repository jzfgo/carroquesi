import { useImperativeHandle, useRef } from 'react'
import { ReceiptConsentBody } from './ReceiptConsentBody'
import { Sheet, type SheetHandle } from './Sheet'

export interface ReceiptConsentSheetHandle {
  close: () => void
}

interface Props {
  onDecision: (consent: 'granted' | 'declined') => void
  onClose: () => void
  busy?: boolean
  ref?: React.Ref<ReceiptConsentSheetHandle>
}

export function ReceiptConsentSheet({
  onDecision,
  onClose,
  busy = false,
  ref,
}: Props) {
  const sheetRef = useRef<SheetHandle>(null)
  useImperativeHandle(
    ref,
    () => ({ close: () => sheetRef.current?.close() }),
    [],
  )
  return (
    <Sheet
      ref={sheetRef}
      className="receipt-consent-sheet"
      label="Escaneo de tickets"
      onClose={onClose}
    >
      <ReceiptConsentBody busy={busy} onDecision={onDecision} />
    </Sheet>
  )
}
