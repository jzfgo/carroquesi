import './DashboardScreen.css'

interface Props {
  failed: boolean
  onRetry: () => void
}

export function ListsLoadState({ failed, onRetry }: Props) {
  if (failed) {
    return (
      <div className="dashboard-screen dashboard-screen--centered">
        <p style={{ margin: 0, color: 'var(--ink-2)' }}>
          No se pudieron cargar tus listas
        </p>
        <button className="dashboard-screen__retry" onClick={onRetry}>
          Reintentar
        </button>
      </div>
    )
  }

  return (
    <div
      role="status"
      aria-label="Cargando"
      className="dashboard-screen dashboard-screen--centered"
    >
      <span className="dashboard-screen__spinner" />
    </div>
  )
}
