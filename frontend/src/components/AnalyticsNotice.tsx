import type { useScreenAnalytics } from '../hooks/useScreenAnalytics'
import './AnalyticsNotice.css'

type AnalyticsNoticeProps = NonNullable<ReturnType<typeof useScreenAnalytics>>

export function AnalyticsNotice({
  provider,
  isAsking,
  reopen,
  decide,
}: AnalyticsNoticeProps) {
  if (!isAsking) {
    return (
      <button className="analytics-notice__reopen" onClick={reopen}>
        Cambiar cookies
      </button>
    )
  }

  return (
    <section className="analytics-notice" aria-label="Aviso de cookies">
      <p className="analytics-notice__copy">
        ¿Nos dejas contar tu visita? {provider.name} usa cookies para saber
        cuánta gente llega a esta página y desde dónde. Si no aceptas, no le
        enviamos nada.{' '}
        <a href={provider.privacyUrl} target="_blank" rel="noreferrer">
          Más información
        </a>
      </p>
      <div className="analytics-notice__actions">
        <button
          className="analytics-notice__choice"
          onClick={() => decide('declined')}
        >
          Rechazar
        </button>
        <button
          className="analytics-notice__choice"
          onClick={() => decide('granted')}
        >
          Aceptar
        </button>
      </div>
    </section>
  )
}
