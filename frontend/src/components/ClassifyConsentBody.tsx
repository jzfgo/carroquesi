import { Tags } from 'lucide-react'
import { ConsentBody } from './ConsentBody'

interface Props {
  onDecision: (consent: 'granted' | 'declined') => void
}

export function ClassifyConsentBody({ onDecision }: Props) {
  return (
    <ConsentBody
      icon={<Tags size={22} />}
      title="Categorías de productos"
      acceptLabel="Activar categorías"
      onDecision={onDecision}
    >
      <p className="consent__body">
        Para agrupar tus productos por tipo (leche, pan, detergente…), cada
        noche enviamos sus nombres y marcas a la IA de Google (Gemini). Pueden
        procesarse fuera de la UE.
      </p>
      <p className="consent__body">
        Incluye todos los productos de las listas de las que eres propietario,
        también los que añaden los demás miembros.
      </p>
    </ConsentBody>
  )
}
