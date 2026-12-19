import { FIELD_SIGILS } from '../lib/parseInput'
import { storeKey } from '../lib/storeKey'
import './FilterBar.css'

interface Props {
  stores: string[]
  query: string
  onChange: (q: string) => void
  hidden?: boolean
}

export function FilterBar({ stores, query, onChange, hidden = false }: Props) {
  if (stores.length === 0) return null

  const activeChip = query.startsWith(FIELD_SIGILS.stores)
    ? (stores.find((s) => storeKey(query.slice(1)) === storeKey(s)) ?? null)
    : null

  return (
    <div
      className={`filter-bar${hidden ? ' filter-bar--hidden' : ''}`}
      role="group"
      aria-label="Filtrar por tienda"
      aria-hidden={hidden || undefined}
      inert={hidden}
    >
      <div className="filter-bar__inner">
        <div className="filter-bar__chips">
          <button
            className={`filter-bar__chip${activeChip === null ? ' filter-bar__chip--active' : ''}`}
            onClick={() => onChange('')}
            aria-pressed={activeChip === null}
          >
            Todas
          </button>
          {stores.map((store) => (
            <button
              key={store}
              className={`filter-bar__chip${activeChip === store ? ' filter-bar__chip--active' : ''}`}
              onClick={() => onChange(`${FIELD_SIGILS.stores}${store}`)}
              aria-pressed={activeChip === store}
            >
              {store}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
