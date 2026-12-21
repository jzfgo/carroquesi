import type { ReactNode } from 'react'
import './Consent.css'

interface Props {
  icon: ReactNode
  title: string
  acceptLabel: string
  onDecision: (consent: 'granted' | 'declined') => void
  busy?: boolean
  children: ReactNode
}

export function ConsentBody({
  icon,
  title,
  acceptLabel,
  onDecision,
  busy = false,
  children,
}: Props) {
  return (
    <div className="consent">
      <span className="consent__icon" aria-hidden="true">
        {icon}
      </span>
      <h2 className="consent__title">{title}</h2>
      {children}
      <p className="consent__body">
        Puedes desactivarlo cuando quieras en Ajustes.
      </p>
      <button
        type="button"
        className="consent__accept"
        disabled={busy}
        onClick={() => onDecision('granted')}
      >
        {acceptLabel}
      </button>
      <button
        type="button"
        className="consent__decline"
        disabled={busy}
        onClick={() => onDecision('declined')}
      >
        Ahora no
      </button>
    </div>
  )
}
