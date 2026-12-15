import { Check, ChevronRight, RotateCcw, ShoppingCart, Tag } from 'lucide-react'
import { Fragment, useEffect, useRef } from 'react'
import { useLongPress } from '../hooks/useLongPress'
import { useOnline } from '../hooks/useOnline'
import { useSwipeToDismissRow } from '../hooks/useSwipeToDismissRow'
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
  onOpenMenu?: (itemId: string) => void
  onDelete?: (itemId: string) => void
  pendingDelete?: boolean
  onUndoDelete?: (itemId: string) => void
  autoFocusUndo?: boolean
  onUndoFocused?: () => void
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
  onOpenMenu,
  onDelete,
  pendingDelete = false,
  onUndoDelete,
  autoFocusUndo = false,
  onUndoFocused,
}: Props) {
  const online = useOnline()
  const undoButtonRef = useRef<HTMLButtonElement>(null)
  const swipe = useSwipeToDismissRow(() => onDelete?.(item.id), {
    disabled: pendingDelete || !onDelete,
    resetOnDismiss: true,
  })
  const longPress = useLongPress(
    () => {
      swipe.cancel()
      onOpenMenu?.(item.id)
    },
    { disabled: pendingDelete || !onOpenMenu },
  )

  useEffect(() => {
    if (!pendingDelete || !autoFocusUndo) return
    undoButtonRef.current?.focus()
    onUndoFocused?.()
  }, [pendingDelete, autoFocusUndo, onUndoFocused])

  if (pendingDelete) {
    return (
      <div className="item-card item-card--undo">
        <button
          ref={undoButtonRef}
          type="button"
          className="item-card__undo"
          onClick={() => onUndoDelete?.(item.id)}
          aria-label={`Deshacer eliminación de ${item.name}`}
        >
          Deshacer
        </button>
      </div>
    )
  }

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
    <div
      className={`item-card item-card--${state}${onOpenMenu ? ' item-card--pressable' : ''}`}
      style={swipe.style}
      aria-hidden={swipe.dismissing || undefined}
      onPointerDown={(e) => {
        longPress.handlers.onPointerDown(e)
        swipe.handlers.onPointerDown(e)
      }}
      onPointerMove={(e) => {
        longPress.handlers.onPointerMove(e)
        swipe.handlers.onPointerMove(e)
      }}
      onPointerUp={(e) => {
        longPress.handlers.onPointerUp(e)
        swipe.handlers.onPointerUp(e)
      }}
      onPointerCancel={() => {
        longPress.handlers.onPointerCancel()
        swipe.handlers.onPointerCancel()
      }}
      onClickCapture={(e) => {
        longPress.handlers.onClickCapture(e)
        swipe.handlers.onClickCapture(e)
      }}
      onContextMenu={longPress.handlers.onContextMenu}
      onTransitionEnd={swipe.handlers.onTransitionEnd}
      onKeyDown={(e) => {
        if (
          onOpenMenu &&
          (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))
        ) {
          e.preventDefault()
          onOpenMenu(item.id)
        }
      }}
    >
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

      {onOpenMenu && (
        <button
          type="button"
          className="item-card__sr-action"
          onClick={() => onOpenMenu(item.id)}
        >
          Más opciones
        </button>
      )}
    </div>
  )
}
