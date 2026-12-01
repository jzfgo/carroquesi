import type { KeyboardEvent, ReactNode } from 'react'
import './PurchaseSheetParts.css'
import './QuantityPriceRow.css'

interface Props {
  id: string
  quantity: string
  priceText: string
  suffix: string
  onQuantityChange: (text: string) => void
  onPriceChange: (text: string) => void
  onQuantityBlur?: () => void
  onPriceBlur?: () => void
  pricePlaceholder?: string
  suggested?: boolean
  children?: ReactNode
}

function blurOnEnter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === 'Enter') e.currentTarget.blur()
}

export function QuantityPriceRow({
  id,
  quantity,
  priceText,
  suffix,
  onQuantityChange,
  onPriceChange,
  onQuantityBlur,
  onPriceBlur,
  pricePlaceholder = '0,00',
  suggested = false,
  children,
}: Props) {
  return (
    <div className="qtyprice-field">
      <label className="psheet-label qtyprice-field__label" htmlFor={id}>
        Cantidad y precio
      </label>
      <div className="qtyprice">
        <input
          id={id}
          className="qtyprice__box qtyprice__qty"
          value={quantity}
          onChange={(e) => onQuantityChange(e.target.value)}
          onBlur={onQuantityBlur}
          onKeyDown={blurOnEnter}
          placeholder="6"
          inputMode="text"
        />
        <span className="qtyprice__x" aria-hidden>
          ×
        </span>
        <div
          className={`qtyprice__box qtyprice__price${
            suggested ? ' qtyprice__price--suggested' : ''
          }`}
        >
          <input
            className="qtyprice__amount"
            aria-label="Precio"
            value={priceText}
            onChange={(e) => onPriceChange(e.target.value)}
            onBlur={onPriceBlur}
            onKeyDown={blurOnEnter}
            placeholder={pricePlaceholder}
            inputMode="decimal"
          />
          <span className="qtyprice__euro">
            €<span className="qtyprice__suffix">{suffix}</span>
          </span>
        </div>
      </div>
      <p className="qtyprice-help">
        Escribe unidades (<code>6</code>) o el peso de lo que pesaste (
        <code>1,12 kg</code>). El precio se ajusta solo.
      </p>
      {children}
    </div>
  )
}
