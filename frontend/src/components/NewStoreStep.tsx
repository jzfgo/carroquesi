import { useState } from 'react'
import { STORE_NAME_MAX_LENGTH } from '../lib/fieldLimits'
import './AdjustProductSheet.css'
import { PrimaryButton, SheetBackButton } from './PurchaseSheetParts'

export function NewStoreStep({
  backLabel,
  onBack,
  onConfirm,
}: {
  backLabel: string
  onBack: () => void
  onConfirm: (store: string) => void
}) {
  const [text, setText] = useState('')
  const confirm = () => {
    const store = text.trim()
    if (store) onConfirm(store)
  }
  return (
    <div className="adjust-sheet__view modal-sheet__view">
      <SheetBackButton label={backLabel} onClick={onBack} />
      <div className="adjust-sheet__body modal-sheet__body">
        <label className="adjust-field">
          <span className="psheet-label adjust-field__label">Tienda</span>
          <input
            className="adjust-field__box"
            value={text}
            maxLength={STORE_NAME_MAX_LENGTH}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') confirm()
            }}
            placeholder="Nombre de la tienda"
            autoFocus
          />
        </label>
      </div>
      <div className="adjust-sheet__footer modal-sheet__foot">
        <PrimaryButton onClick={confirm} disabled={text.trim() === ''}>
          Usar esta tienda
        </PrimaryButton>
      </div>
    </div>
  )
}
