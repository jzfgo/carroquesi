import { ChevronRight } from 'lucide-react'
import { useSwipeToDismissRow } from '../hooks/useSwipeToDismissRow'
import { formatFrequency, formatLastPurchase } from '../lib/suggestions'
import type { DueSuggestion } from '../types'
import './productRow.css'
import './SuggestionRow.css'

interface Props {
  suggestion: DueSuggestion
  onAdd: (s: DueSuggestion) => void
  onDismiss: (s: DueSuggestion) => void
}

export function SuggestionRow({ suggestion, onAdd, onDismiss }: Props) {
  const swipe = useSwipeToDismissRow(() => onDismiss(suggestion))

  const meta = `${formatFrequency(suggestion.median_interval_days)} · ${formatLastPurchase(
    suggestion.days_since_last,
  )}`

  return (
    <div
      className={`suggestion-row${swipe.dismissing ? ' suggestion-row--dismissing' : ''}`}
      style={swipe.style}
      aria-hidden={swipe.dismissing || undefined}
      {...swipe.handlers}
    >
      <button
        type="button"
        className="suggestion-row__accept"
        onClick={() => onAdd(suggestion)}
        aria-label={`Añadir ${suggestion.name}`}
      >
        <span
          className="product-row__circle suggestion-row__circle"
          aria-hidden
        />
        <span className="suggestion-row__text">
          <span className="suggestion-row__name">{suggestion.name}</span>
          <span className="suggestion-row__meta">{meta}</span>
        </span>
        <ChevronRight
          size={16}
          className="product-row__chevron suggestion-row__chevron"
          aria-hidden
        />
      </button>
      <button
        type="button"
        className="suggestion-row__dismiss-sr"
        onClick={() => onDismiss(suggestion)}
      >
        Descartar sugerencia
      </button>
    </div>
  )
}
