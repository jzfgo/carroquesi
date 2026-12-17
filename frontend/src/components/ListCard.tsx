import { Star } from 'lucide-react'
import type { CSSProperties } from 'react'
import { parseServerInstant } from '../lib/serverInstant'
import type { ApiList } from '../types'
import './ListCard.css'

interface Props {
  list: ApiList
  onClick: () => void
  dragHandleProps?: Record<string, unknown>
  style?: CSSProperties
  isDragging?: boolean
}

function lastActivityLabel(updatedAt: string): string {
  return parseServerInstant(updatedAt).toLocaleDateString('es', {
    day: 'numeric',
    month: 'short',
  })
}

export function ListCard({
  list,
  onClick,
  dragHandleProps,
  style,
  isDragging,
}: Props) {
  const { name, emoji, is_default, updated_at } = list
  const date = lastActivityLabel(updated_at)

  return (
    <button
      className={`list-card${isDragging ? ' list-card--dragging' : ''}`}
      style={style}
      onClick={onClick}
      aria-label={`${name}${is_default ? ', lista predeterminada' : ''}, ${date}`}
      {...dragHandleProps}
    >
      <span className="list-card__emoji" aria-hidden>
        {emoji}
      </span>
      <span className="list-card__name">{name}</span>
      {is_default && (
        <Star
          size={14}
          fill="currentColor"
          className="list-card__default-star"
          aria-hidden
        />
      )}
      <span className="list-card__date">{date}</span>
    </button>
  )
}
