import { ChevronDown, Store } from 'lucide-react'
import { storeKey } from '../lib/storeKey'
import './StoreSelect.css'

export const ADD_STORE = '__add_store__'

interface Props {
  options: string[]
  value: string
  onSelect: (value: string) => void
  onAddNew: () => void
  emptyLabel?: string
  placeholder?: string
  className?: string
}

export function StoreSelect({
  options,
  value,
  onSelect,
  onAddNew,
  emptyLabel,
  placeholder = 'Elige tienda',
  className,
}: Props) {
  const resolved =
    value === '' || value === ADD_STORE
      ? value
      : (options.find((o) => storeKey(o) === storeKey(value)) ?? value)
  const orphan =
    resolved !== '' && resolved !== ADD_STORE && !options.includes(resolved)

  return (
    <span className={`store-select${className ? ` ${className}` : ''}`}>
      <Store size={13} className="store-select__icon" aria-hidden />
      <select
        className="store-select__control"
        value={resolved}
        aria-label="Tienda"
        onChange={(e) => {
          const v = e.target.value
          if (v === ADD_STORE) onAddNew()
          else onSelect(v)
        }}
      >
        {emptyLabel != null ? (
          <option value="">{emptyLabel}</option>
        ) : (
          resolved === '' && (
            <option value="" disabled hidden>
              {placeholder}
            </option>
          )
        )}
        {orphan && <option value={resolved}>{resolved}</option>}
        {options.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
        <option value={ADD_STORE}>+ otra</option>
      </select>
      <ChevronDown size={14} className="store-select__chevron" aria-hidden />
    </span>
  )
}
