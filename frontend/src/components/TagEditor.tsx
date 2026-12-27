import { Hash, Tag } from 'lucide-react'
import { useRef, useState } from 'react'
import { BRAND_MAX_LENGTH } from '../lib/fieldLimits'
import { clientSideSuggestions } from '../lib/suggestions'
import type { ListItem, TagField } from '../types'
import { ClearField } from './ClearField'
import './TagEditor.css'

const TAG_META: Record<TagField, { icon: React.ReactNode; label: string }> = {
  brand: { icon: <Tag size={14} />, label: 'Marca' },
  quantity: { icon: <Hash size={14} />, label: 'Cantidad' },
}

interface Props {
  item: ListItem
  field: TagField
  items: ListItem[]
  onSave: (value: string | null) => void
}

export function TagEditor({ item, field, items, onSave }: Props) {
  const tagValues = {
    brand: item.brand,
    quantity: item.quantity,
  } satisfies Record<TagField, string | null>
  const currentValue = tagValues[field]
  const [input, setInput] = useState(currentValue ?? '')
  const inputRef = useRef<HTMLInputElement>(null)
  const { icon, label } = TAG_META[field]

  const suggestions =
    field !== 'quantity' ? clientSideSuggestions(items, field, input) : []

  function handleSave() {
    const trimmed = input.trim()
    onSave(trimmed.length > 0 ? trimmed : null)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleSave()
    }
  }

  return (
    <div className="tag-editor modal-sheet__view">
      <div className="tag-editor__body modal-sheet__body">
        <div className="tag-editor__header">
          <span>
            {icon} {label}
          </span>
          <span className="tag-editor__item-name"> · {item.name}</span>
        </div>

        <ClearField
          label={label.toLowerCase()}
          hasValue={input.length > 0}
          onClear={() => {
            setInput('')
            inputRef.current?.focus()
          }}
        >
          <input
            ref={inputRef}
            className="tag-editor__input"
            type="text"
            value={input}
            maxLength={field === 'brand' ? BRAND_MAX_LENGTH : undefined}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            autoFocus
            aria-label={label}
          />
        </ClearField>

        {suggestions.length > 0 && (
          <div className="tag-editor__suggestions">
            {suggestions.map((s) => (
              <button
                key={s}
                className="tag-editor__suggestion"
                onClick={() => setInput(s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
      <button
        className="tag-editor__save modal-sheet__foot"
        onClick={handleSave}
        aria-label="Hecho"
      >
        Hecho
      </button>
    </div>
  )
}
