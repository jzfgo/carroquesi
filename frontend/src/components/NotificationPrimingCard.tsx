import { Bell, X } from 'lucide-react'
import type { PushInviteKind } from '../hooks/usePushInvite'
import { ChoiceDiscs } from './ChoiceDiscs'
import './NotificationPrimingCard.css'

interface Props {
  kind: PushInviteKind
  leaving: boolean
  onAccept: () => void
  onDismiss: () => void
}

const CHOSEN = { ask: undefined, declining: 'no', enabling: 'yes' } as const

export function NotificationPrimingCard({
  kind,
  leaving,
  onAccept,
  onDismiss,
}: Props) {
  return (
    <aside
      className={
        leaving ? 'push-priming push-priming--leaving' : 'push-priming'
      }
      aria-label="Notificaciones"
    >
      <Bell
        className="push-priming__icon"
        size={20}
        strokeWidth={1.8}
        aria-hidden
      />
      {kind === 'install' ? (
        <p className="push-priming__text">
          Añade CarroQueSí a tu pantalla de inicio para recibir notificaciones
        </p>
      ) : (
        <div className="push-priming__text">
          <p className="push-priming__title" role="status">
            {kind === 'enabling'
              ? 'Activando notificaciones…'
              : '¿Activar notificaciones?'}
          </p>
          <p className="push-priming__detail">Cuando añadan o compren</p>
        </div>
      )}
      {kind !== 'install' && (
        <ChoiceDiscs
          noLabel="Ahora no"
          yesLabel="Activar notificaciones"
          onNo={onDismiss}
          onYes={onAccept}
          chosen={CHOSEN[kind]}
        />
      )}
      {kind === 'install' && (
        <button
          type="button"
          className="push-priming__dismiss"
          onClick={onDismiss}
          aria-label="Descartar"
        >
          <X size={18} aria-hidden />
        </button>
      )}
    </aside>
  )
}
