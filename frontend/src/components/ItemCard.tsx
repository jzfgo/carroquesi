import { Check, ChevronRight, RotateCcw, ShoppingCart, Tag } from 'lucide-react'
import { Fragment } from 'react'
import { useOnline } from '../hooks/useOnline'
import {
  formatAmount,
  formatBasisPrice,
  formatUnitPrice,
} from '../lib/formatPrice'
import { formatQuantity, formatQuantityColumn } from '../lib/formatQuantity'
import { isTripOpen } from '../lib/isTripOpen'
import { parseQuantityFactor, unitPrice } from '../lib/itemCost'
import { hasSize, packSegments } from '../lib/packFormat'
import { parseServerInstant } from '../lib/serverInstant'
import type { ListItem } from '../types'
import './ItemCard.css'
import './productRow.css'

interface Props {
  item: ListItem
  onTogglePurchased: (itemId: string) => void
  onOpenActions: (itemId: string) => void
  onClone?: (itemId: string) => void
}

function purchasedToday(purchasedAt: string | null): boolean {
  if (!purchasedAt) return false
  const d = parseServerInstant(purchasedAt)
  const now = new Date()
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  )
}

export function ItemCard({
  item,
  onTogglePurchased,
  onOpenActions,
  onClone,
}: Props) {
  const online = useOnline()
  const inCart = item.purchased && isTripOpen(item.purchase_ends_at)
  const bought = item.purchased && !inCart

  const rebuy = bought && !!onClone && !purchasedToday(item.purchased_at)

  const displayQty =
    item.purchased && item.purchased_quantity != null
      ? item.purchased_quantity
      : item.quantity

  const pack = item.price_per === 'KILOGRAM' ? null : (item.pack ?? null)

  const meta = [
    bought && displayQty ? formatQuantity(displayQty) : null,
    ...(pack ? packSegments(pack, true) : []),
    item.brand,
  ].filter((segment): segment is string => !!segment)

  const state = inCart ? 'cart' : bought ? 'bought' : 'pending'

  return (
    <div className={`item-card item-card--${state}`}>
      {rebuy ? (
        <button
          className="item-card__rebuy"
          onClick={() => onClone(item.id)}
          aria-label="Volver a comprar"
        >
          <RotateCcw size={18} aria-hidden />
        </button>
      ) : (
        <button
          role="checkbox"
          aria-checked={item.purchased}
          className={`product-row__circle item-card__circle${online ? '' : ' item-card__circle--offline'}`}
          onClick={() => onTogglePurchased(item.id)}
          aria-label={
            item.purchased ? 'Marcar como no comprado' : 'Marcar como comprado'
          }
        >
          {inCart && <ShoppingCart size={13} aria-hidden />}
          {bought && <Check size={15} strokeWidth={3} aria-hidden />}
        </button>
      )}

      <button
        className="item-card__body"
        onClick={() => onOpenActions(item.id)}
      >
        <span className="item-card__text">
          <span className="item-card__name">{item.name}</span>
          {meta.length > 0 && (
            <span className="item-card__meta">
              {meta.map((segment, i) => (
                <Fragment key={i}>
                  {i > 0 && ' '}
                  <span className="item-card__segment">
                    {i < meta.length - 1 ? `${segment} ·` : segment}
                  </span>
                </Fragment>
              ))}
            </span>
          )}
        </span>
        {!bought && displayQty && (
          <span className="item-card__qty">
            {formatQuantityColumn(displayQty)}
          </span>
        )}
        {bought &&
          item.price != null &&
          (() => {
            const price = item.price
            const factor = parseQuantityFactor(displayQty, item.price_per)
            const total = factor != null ? price * factor : null
            const shelf = hasSize(pack)
              ? unitPrice(price, displayQty, item.price_per, pack)
              : null
            const unit = shelf
              ? formatBasisPrice(shelf.value, shelf.basis, true)
              : factor !== 1
                ? formatUnitPrice(price, item.price_per, true)
                : null
            return (
              <span className="item-card__amount">
                <span className="item-card__amount-total">
                  {item.price_before != null && (
                    <Tag
                      size={15}
                      strokeWidth={2.2}
                      className="item-card__reduced"
                      role="img"
                      aria-label="Precio bajado"
                    />
                  )}
                  {total != null
                    ? formatAmount(total)
                    : formatUnitPrice(price, item.price_per, true)}
                </span>
                {total != null && unit != null && (
                  <span className="item-card__amount-unit">{unit}</span>
                )}
              </span>
            )
          })()}
      </button>

      <ChevronRight
        size={16}
        className="product-row__chevron item-card__chevron"
        aria-hidden
      />
    </div>
  )
}
