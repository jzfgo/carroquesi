import { RotateCcw, Trash2 } from 'lucide-react'
import { useRef } from 'react'
import type { ListItem } from '../types'
import './ItemActionSheet.css'
import { Sheet, type SheetHandle } from './Sheet'

interface Props {
  item: ListItem
  onRebuy?: () => void
  onDelete: () => void
  onClose: () => void
}

export function ItemActionSheet({ item, onRebuy, onDelete, onClose }: Props) {
  const sheetRef = useRef<SheetHandle>(null)

  return (
    <Sheet
      ref={sheetRef}
      className="item-action-sheet"
      label={item.name}
      onClose={onClose}
    >
      <div className="item-actions modal-sheet__body">
        <p className="item-actions__title">{item.name}</p>
        {item.purchased && onRebuy && (
          <button
            type="button"
            className="item-actions__row"
            onClick={() => {
              onRebuy()
              sheetRef.current?.close()
            }}
          >
            <RotateCcw size={18} className="item-actions__icon" aria-hidden />
            <span className="item-actions__label">Volver a comprar</span>
          </button>
        )}
        <button
          type="button"
          className="item-actions__row item-actions__row--danger"
          onClick={() => {
            onDelete()
            sheetRef.current?.close()
          }}
        >
          <Trash2 size={18} className="item-actions__icon" aria-hidden />
          <span className="item-actions__label">Eliminar</span>
        </button>
      </div>
    </Sheet>
  )
}
