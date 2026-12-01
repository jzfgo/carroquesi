import { formatAmount } from '../lib/formatPrice'
import { labelCode } from '../lib/weighedLabel'
import { CameraScanner } from './CameraScanner'

interface Props {
  lineName: string
  lineTotal: number | null
  onDetect: (code: string | null) => void
  onClose: () => void
}

export function LabelScanner({
  lineName,
  lineTotal,
  onDetect,
  onClose,
}: Props) {
  return (
    <CameraScanner
      formats={['code_128', 'qr_code']}
      hint="Apunta al código de barras de la etiqueta"
      wide
      caption={
        <span className="barcode-scanner__target">
          <span className="barcode-scanner__target-eyebrow">Etiqueta para</span>
          <span className="barcode-scanner__target-line">
            <span className="barcode-scanner__target-name">{lineName}</span>
            {lineTotal != null && (
              <span className="barcode-scanner__target-total">
                {formatAmount(lineTotal)}
              </span>
            )}
          </span>
        </span>
      }
      onDetect={(raw) => onDetect(labelCode(raw))}
      onClose={onClose}
    />
  )
}
