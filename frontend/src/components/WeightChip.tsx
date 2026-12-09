import { ScanBarcode } from 'lucide-react'
import './WeightChip.css'

interface Props {
  lineName: string
  onClick: () => void
  className?: string
}

export function WeightChip({ lineName, onClick, className }: Props) {
  return (
    <button
      type="button"
      className={`weight-chip${className ? ` ${className}` : ''}`}
      onClick={onClick}
      aria-label={`Escanear la etiqueta de «${lineName}»`}
    >
      <ScanBarcode size={14} aria-hidden />
      Peso
    </button>
  )
}

export function ScanLabelButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="scan-label-button" onClick={onClick}>
      <ScanBarcode size={17} aria-hidden />
      Escanear etiqueta
    </button>
  )
}
