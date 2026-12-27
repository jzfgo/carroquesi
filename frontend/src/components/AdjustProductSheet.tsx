import { Check, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { BRAND_MAX_LENGTH } from '../lib/fieldLimits'
import { formatAmount, formatFigure, parseAmount } from '../lib/formatPrice'
import {
  deriveUnit,
  type PackFormat,
  parseQuantityFactor,
} from '../lib/itemCost'
import { formatPack, samePack } from '../lib/packFormat'
import type { LineLabel } from '../lib/weighedLabel'
import './AdjustProductSheet.css'
import { ClearField } from './ClearField'
import { PackFormatField } from './PackFormatField'
import { PrimaryButton, SheetBackButton } from './PurchaseSheetParts'
import { QuantityPriceRow } from './QuantityPriceRow'
import { ScanLabelButton } from './WeightChip'

export interface DraftLine {
  item_id: string | null
  name: string
  brand: string | null
  quantity: string | null
  price: number | null
  price_per: 'KILOGRAM' | null
  included: boolean
  suggested: { price: number; price_per: 'KILOGRAM' | null } | null
  ean: string | null
  bought_by_weight: boolean
  label: LineLabel | null
  pack: PackFormat | null
  packFromName?: boolean
  packEdited?: boolean
  nameAsEntered?: string | null
  packUndone?: boolean
}

interface Props {
  line: DraftLine
  isNew: boolean
  onDone: (line: DraftLine) => void
  onRemove: () => void
  onBack: () => void
  onScanLabel?: (draft: DraftLine) => void
  onDirtyChange?: (dirty: boolean) => void
  containers?: string[]
}

export function AdjustProductSheet({
  line,
  isNew,
  onDone,
  onRemove,
  onBack,
  onScanLabel,
  onDirtyChange,
  containers = [],
}: Props) {
  const [name, setName] = useState(line.name)
  const [brand, setBrand] = useState(line.brand ?? '')
  const nameRef = useRef<HTMLInputElement>(null)
  const brandRef = useRef<HTMLInputElement>(null)
  const nameLabelId = useId()
  const brandLabelId = useId()
  const [quantity, setQuantity] = useState(line.quantity ?? '')
  const startPrice = line.price != null ? formatFigure(line.price) : ''
  const [priceText, setPriceText] = useState(startPrice)
  const [priceTouched, setPriceTouched] = useState(line.price != null)
  const [pack, setPack] = useState<PackFormat | null | undefined>(line.pack)
  const [undone, setUndone] = useState(!!line.packUndone)
  const startPack = undone ? null : line.pack

  const sameQuantity = quantity === (line.quantity ?? '')
  const samePrice = priceText === startPrice
  const dirty =
    name !== line.name ||
    brand !== (line.brand ?? '') ||
    !sameQuantity ||
    !samePrice ||
    pack === undefined ||
    !samePack(pack, startPack) ||
    undone !== !!line.packUndone
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  const showSuggestion =
    line.suggested != null && !priceTouched && priceText === ''
  const onSuggestion =
    line.suggested != null &&
    sameQuantity &&
    (showSuggestion || priceText === formatFigure(line.suggested.price))

  const pricePer =
    sameQuantity && line.price != null
      ? line.price_per
      : onSuggestion
        ? line.suggested!.price_per
        : deriveUnit(quantity).pricePer
  const suffix = pricePer === 'KILOGRAM' ? '/kg' : '/ud'
  const price = parseAmount(priceText)
  const factor = parseQuantityFactor(quantity, pricePer)
  const lineTotal = price != null && factor != null ? price * factor : null

  const draft = (): DraftLine => {
    if (!dirty) return line
    const nextPrice = samePrice ? line.price : price
    const nextPricePer = nextPrice != null ? pricePer : null
    return {
      ...line,
      name: name.trim(),
      brand: brand.trim() || null,
      quantity: quantity.trim() || null,
      price: nextPrice,
      price_per: nextPricePer,
      pack: pack === undefined ? startPack : pack,
      packEdited:
        line.packEdited || (pack !== undefined && !samePack(pack, startPack)),
      packUndone: undone,
    }
  }

  const canUndo =
    !undone &&
    !!line.packFromName &&
    !line.packEdited &&
    !!line.nameAsEntered &&
    line.pack != null &&
    samePack(pack ?? null, line.pack)

  const undoFromName = () => {
    if (!line.nameAsEntered) return
    setName(line.nameAsEntered)
    setPack(null)
    setUndone(true)
  }

  const sourceNote = undone ? (
    !line.packUndone && line.pack ? (
      <>«{formatPack(line.pack)}» vuelve al nombre y se queda en él.</>
    ) : undefined
  ) : line.packFromName && !line.packEdited ? (
    <>
      Sacado del nombre del producto. Corrígelo si no es así.
      {canUndo && (
        <>
          {' '}
          <button
            type="button"
            className="adjust-sheet__undo"
            aria-label={`Deshacer: dejar «${formatPack(line.pack!)}» en el nombre`}
            onClick={undoFromName}
          >
            Deshacer
          </button>
        </>
      )}
    </>
  ) : undefined

  const commit = () => onDone(draft())

  const confirmSuggested = () => {
    if (!line.suggested) return
    setPriceText(formatFigure(line.suggested.price))
    setPriceTouched(true)
  }

  return (
    <div className="adjust-sheet__view modal-sheet__view">
      <SheetBackButton label="Cerrar compra" onClick={onBack} />

      <div className="adjust-sheet__body modal-sheet__body">
        <label className="adjust-field">
          <span id={nameLabelId} className="psheet-label adjust-field__label">
            Producto
          </span>
          <ClearField
            label="producto"
            hasValue={name.length > 0}
            onClear={() => {
              setName('')
              nameRef.current?.focus()
            }}
          >
            <input
              ref={nameRef}
              aria-labelledby={nameLabelId}
              className="adjust-field__box"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre del producto"
            />
          </ClearField>
        </label>

        <QuantityPriceRow
          id="adjust-qty"
          quantity={quantity}
          priceText={priceText}
          suffix={suffix}
          onQuantityChange={setQuantity}
          onPriceChange={(text) => {
            setPriceText(text)
            setPriceTouched(true)
          }}
          pricePlaceholder={
            showSuggestion ? formatFigure(line.suggested!.price) : '0,00'
          }
          suggested={showSuggestion}
        >
          {onScanLabel && (
            <ScanLabelButton onClick={() => onScanLabel(draft())} />
          )}
          {showSuggestion ? (
            <div className="adjust-suggest">
              <span className="adjust-suggest__q">
                ¿Usar el último precio registrado en esta tienda?
              </span>
              <button
                type="button"
                className="adjust-suggest__disc adjust-suggest__disc--no"
                onClick={() => setPriceTouched(true)}
                aria-label="No usar el precio sugerido"
              >
                <X size={15} strokeWidth={2.4} aria-hidden />
              </button>
              <button
                type="button"
                className="adjust-suggest__disc adjust-suggest__disc--yes"
                onClick={confirmSuggested}
                aria-label="Usar el precio sugerido"
              >
                <Check size={15} strokeWidth={2.4} aria-hidden />
              </button>
            </div>
          ) : (
            <div className="adjust-linetotal">
              <span className="adjust-linetotal__label">Importe</span>
              <span className="adjust-linetotal__value">
                {lineTotal != null ? formatAmount(lineTotal) : '—'}
              </span>
            </div>
          )}
        </QuantityPriceRow>

        {pricePer !== 'KILOGRAM' && (
          <PackFormatField
            key={undone ? 'undone' : 'kept'}
            initial={startPack}
            price={price}
            units={factor}
            onChange={setPack}
            foldWhenEmpty={!undone || !!line.packUndone}
            containers={containers}
            hasEan={line.ean != null}
            sourceNote={sourceNote}
          />
        )}

        <label className="adjust-field">
          <span id={brandLabelId} className="psheet-label adjust-field__label">
            Marca <span className="adjust-field__opt">· opcional</span>
          </span>
          <ClearField
            label="marca"
            hasValue={brand.length > 0}
            onClear={() => {
              setBrand('')
              brandRef.current?.focus()
            }}
          >
            <input
              ref={brandRef}
              aria-labelledby={brandLabelId}
              className="adjust-field__box"
              value={brand}
              maxLength={BRAND_MAX_LENGTH}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="—"
            />
          </ClearField>
        </label>
      </div>

      <div className="adjust-sheet__footer modal-sheet__foot">
        <PrimaryButton
          onClick={commit}
          disabled={name.trim() === '' || pack === undefined}
        >
          Hecho
        </PrimaryButton>
        <button
          type="button"
          className="adjust-sheet__remove"
          onClick={onRemove}
        >
          {isNew ? 'Descartar' : 'Quitar del carro'}
        </button>
      </div>
    </div>
  )
}
