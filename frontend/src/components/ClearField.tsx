import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import './ClearField.css'

interface Props {
  hasValue: boolean
  onClear: () => void
  className?: string
  children: ReactNode
}

export function ClearField({ hasValue, onClear, className, children }: Props) {
  return (
    <div className={className ? `clear-field ${className}` : 'clear-field'}>
      {children}
      {hasValue && (
        <button
          type="button"
          className="clear-field__btn"
          aria-label="Borrar"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClear}
        >
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
