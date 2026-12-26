import { useState } from 'react'
import { formatAmount, formatFigure, parseAmount } from '../lib/formatPrice'
import { formatQuantityInline } from '../lib/formatQuantity'
import { isWeight, lineAmount } from '../lib/itemCost'
import { PillRadios } from './PillRadios'
import './PriceField.css'

type Unit = 'ud' | 'kg'

const UNITS: { value: Unit; label: string }[] = [
  { value: 'ud', label: '€/ud' },
  { value: 'kg', label: '€/kg' },
]

export interface LinePrice {
  price: number | null
  price_per: 'KILOGRAM' | null
}

interface Props {
  price: number | null
  pricePer: 'KILOGRAM' | null
  quantity: string | null
  clearable: boolean
  onDone: (price: LinePrice) => void
}

export function PriceField({
  price,
  pricePer,
  quantity,
  clearable,
  onDone,
}: Props) {
  const startText = price === null ? '' : formatFigure(price)
  const startsPerKilo =
    price === null ? isWeight(quantity) : pricePer === 'KILOGRAM'
  const [text, setText] = useState(startText)
  const [unit, setUnit] = useState<Unit>(startsPerKilo ? 'kg' : 'ud')

  const per = unit === 'kg' ? 'KILOGRAM' : null
  const empty = text.trim() === ''
  const typed = text === startText ? price : parseAmount(text)
  const amount = typed ? lineAmount(typed, per, quantity) : null
  const ready = empty ? clearable : !!typed

  function done() {
    if (!ready) return
    onDone(
      empty
        ? { price: null, price_per: null }
        : { price: typed, price_per: per },
    )
  }

  return (
    <div className="price-field modal-sheet__view">
      <div className="price-field__body modal-sheet__body">
        <div className="price-field__row">
          <input
            className="price-field__input"
            type="text"
            inputMode="decimal"
            placeholder="0,00"
            aria-label="Precio"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') done()
            }}
            autoFocus
          />
          <PillRadios
            className="pills--segmented price-field__unit"
            label="Unidad del precio"
            options={UNITS}
            value={unit}
            onChange={setUnit}
          />
        </div>
        {amount !== null && quantity && (
          <div className="price-field__amount">
            <span className="price-field__amount-label">
              Importe{' '}
              <span className="price-field__quantity">
                {formatQuantityInline(quantity)}
              </span>
            </span>
            <span className="price-field__total">{formatAmount(amount)}</span>
          </div>
        )}
      </div>
      <button
        type="button"
        className="ficha__done-btn price-field__done modal-sheet__foot"
        disabled={!ready}
        onClick={done}
      >
        Hecho
      </button>
    </div>
  )
}
