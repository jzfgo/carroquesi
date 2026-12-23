import { type CSSProperties, type KeyboardEvent, useRef } from 'react'
import './PillRadios.css'

export function PillRadios<T extends string>({
  className,
  label,
  options,
  value,
  onChange,
}: {
  className: string
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const current = options.findIndex((o) => o.value === value)

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      event.key
    ]
    if (!step) return
    event.preventDefault()
    const next = (current + step + options.length) % options.length
    onChange(options[next].value)
    refs.current[next]?.focus()
  }

  return (
    <div className={`pills ${className}`} role="radiogroup" aria-label={label}>
      <span
        className="pills__pill"
        style={{ '--at': current } as CSSProperties}
        aria-hidden
      />
      {options.map((option, i) => (
        <button
          key={option.value}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          tabIndex={option.value === value ? 0 : -1}
          onClick={() => {
            if (option.value !== value) onChange(option.value)
          }}
          onKeyDown={onKeyDown}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
