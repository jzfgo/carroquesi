import { Receipt } from 'lucide-react'
import { ConsentBody } from './ConsentBody'

interface Props {
  onDecision: (consent: 'granted' | 'declined') => void
  busy?: boolean
}

export function ReceiptConsentBody({ onDecision, busy = false }: Props) {
  return (
    <ConsentBody
      icon={<Receipt size={22} />}
      title="Escaneo de tickets"
      acceptLabel="Activar escaneo"
      onDecision={onDecision}
      busy={busy}
    >
      <p className="consent__body">
        Para leer un ticket, enviamos la foto o el PDF a la IA de Google
        (Gemini), que saca los productos y sus precios. Puede procesarse fuera
        de la UE. Guardamos el ticket para que puedas volver a verlo.
      </p>
    </ConsentBody>
  )
}
