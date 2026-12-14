import { Search, X } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type AnimationEvent,
  type KeyboardEvent,
} from 'react'
import './SmartSearchPill.css'

interface Props {
  query: string
  onChange: (q: string) => void
  onClose: () => void
}

export function SmartSearchPill({ query, onChange, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const requestClose = () => {
    if (closing) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onClose()
      return
    }
    setClosing(true)
  }

  const handleAnimationEnd = (e: AnimationEvent<HTMLDivElement>) => {
    if (closing && e.target === e.currentTarget) onClose()
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      requestClose()
    }
  }

  return (
    <div
      className={closing ? 'search-pill search-pill--closing' : 'search-pill'}
      role="search"
      onKeyDown={handleKeyDown}
      onAnimationEnd={handleAnimationEnd}
    >
      <Search className="search-pill__icon" size={15} aria-hidden />
      <input
        ref={inputRef}
        className="search-pill__input"
        type="text"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        readOnly={closing}
        placeholder="@tienda #marca nombre…"
        aria-label="Buscar en la lista"
      />
      <button
        type="button"
        className="search-pill__clear"
        onClick={requestClose}
        aria-label="Cerrar búsqueda"
      >
        <X size={15} />
      </button>
    </div>
  )
}
