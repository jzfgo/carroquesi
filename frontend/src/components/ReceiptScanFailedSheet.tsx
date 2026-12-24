import { ImageOff, RotateCw } from 'lucide-react'
import './ReceiptIllegibleSheet.css'
import { Sheet } from './Sheet'

interface Props {
  unreadable: boolean
  onRetry: () => void
  onPickAnother: () => void
  onClose: () => void
}

export function ReceiptScanFailedSheet({
  unreadable,
  onRetry,
  onPickAnother,
  onClose,
}: Props) {
  const title = unreadable
    ? 'No se pudo leer el ticket'
    : 'No se pudo procesar el ticket'
  return (
    <Sheet className="rill" label={title} onClose={onClose}>
      <div className="rill-head">
        <span className="rill-head__thumb" aria-hidden>
          <ImageOff size={20} strokeWidth={1.8} />
        </span>
        <span className="rill-head__text">
          <span className="rill-head__title">{title}</span>
          <span className="rill-head__sub">
            {unreadable
              ? 'Puedes reintentarlo con la misma foto o elegir otra'
              : 'Comprueba la conexión y reintenta con la misma foto'}
          </span>
        </span>
      </div>

      <div className="rill-actions">
        <button
          type="button"
          className="rill-btn rill-btn--primary"
          onClick={onRetry}
        >
          <RotateCw size={16} strokeWidth={1.8} aria-hidden />
          Reintentar
        </button>
        <button
          type="button"
          className="rill-btn rill-btn--secondary"
          onClick={onPickAnother}
        >
          Elegir otra foto
        </button>
        <button
          type="button"
          className="rill-btn rill-btn--tertiary"
          onClick={onClose}
        >
          Cancelar
        </button>
      </div>
    </Sheet>
  )
}
