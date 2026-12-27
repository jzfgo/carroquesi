import { ScanBarcode, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { recentContainers } from '../lib/containers'
import { NAME_MAX_LENGTH } from '../lib/fieldLimits'
import { foldText } from '../lib/foldText'
import {
  formatAmount,
  formatFigure,
  formatUnitPrice,
  parseAmount,
} from '../lib/formatPrice'
import {
  deriveUnit,
  type PackFormat,
  parseQuantityFactor,
} from '../lib/itemCost'
import { parseInput } from '../lib/parseInput'
import {
  effectiveLineTotal,
  effectiveQuantity,
  effectiveQuantityDisplay,
  effectiveUnitPrice,
  type ItemRef,
  type LineState,
  lineTotal,
  quantityDisplay,
  quantityString,
  type ReceiptLine,
  sameQuantityText,
  unitPriceToTotal,
} from '../lib/receiptReview'
import type { Suggestion } from '../types'
import { ClearField } from './ClearField'
import { PackFormatField } from './PackFormatField'
import { PrimaryButton, SheetBackButton } from './PurchaseSheetParts'
import { QuantityPriceRow } from './QuantityPriceRow'
import { ScanLabelButton } from './WeightChip'

const LEADING_NUMBER = /^\d+(?:[.,]\d+)?/

interface Props {
  line: ReceiptLine
  candidateItems: ItemRef[]
  radioId: string | null
  createText: string
  userEdited?: boolean
  suggestions?: Suggestion[]
  onPickSuggestion?: (suggestion: Suggestion) => void
  onSelectRadio: (id: string | null) => void
  onChangeCreateText: (text: string) => void
  onRequestScan?: () => void
  scannedCode?: string | null
  onClearScannedCode?: () => void
  onAssign: () => void
  onBack: () => void
  state: LineState | undefined
  onChangeQuantity: (quantity: string | null) => void
  onChangePrice: (price: number, total: number | null) => void
  pack: PackFormat | null
  packFromReceipt?: boolean
  onChangePack: (pack: PackFormat | null) => void
  onScanLabel?: () => void
  backLabel?: string
  targeted?: boolean
}

function matchesQuery(name: string, query: string): boolean {
  return foldText(name).includes(foldText(query))
}

function itemSubLabel(item: ItemRef, targeted: boolean): string {
  if (targeted) {
    if (item.price == null) return 'sin precio'
    return formatUnitPrice(item.price, item.price_per, true)
  }
  if (item.purchased) return 'en el carro'
  const store = item.stores[0]
  return store ? `pendiente · ${store}` : 'pendiente'
}

export function ReceiptLineResolveBody({
  line,
  candidateItems,
  radioId,
  createText,
  userEdited = false,
  suggestions = [],
  onPickSuggestion,
  onSelectRadio,
  onChangeCreateText,
  onRequestScan,
  scannedCode = null,
  onClearScannedCode,
  onAssign,
  onBack,
  state,
  onChangeQuantity,
  onChangePrice,
  pack,
  packFromReceipt = false,
  onChangePack,
  onScanLabel,
  backLabel = 'Revisar ticket',
  targeted = false,
}: Props) {
  const qtyBase = effectiveQuantityDisplay(line, state)
  const priceBase = formatFigure(effectiveUnitPrice(line, state))
  const [qtyDraft, setQtyDraft] = useState(qtyBase)
  const [priceDraft, setPriceDraft] = useState(priceBase)
  const [seen, setSeen] = useState({ qty: qtyBase, price: priceBase })
  if (seen.qty !== qtyBase || seen.price !== priceBase) {
    setSeen({ qty: qtyBase, price: priceBase })
    setQtyDraft(qtyBase)
    setPriceDraft(priceBase)
  }

  function commitQuantity() {
    if (qtyDraft === qtyBase) return
    const text = qtyDraft.trim()
    const number = LEADING_NUMBER.exec(text)
    if (!number || parseFloat(number[0].replace(',', '.')) === 0) {
      setQtyDraft(qtyBase)
      return
    }
    if (sameQuantityText(text, effectiveQuantity(line, state))) {
      setQtyDraft(qtyBase)
      return
    }
    if (sameQuantityText(text, quantityString(line))) {
      onChangeQuantity(null)
      setQtyDraft(quantityDisplay(line))
      return
    }
    onChangeQuantity(text)
  }

  function commitPrice() {
    if (priceDraft === priceBase) return
    const price = parseAmount(priceDraft)
    const total =
      price == null
        ? null
        : unitPriceToTotal(price, effectiveQuantity(line, state))
    if (price == null || total == null) {
      setPriceDraft(priceBase)
      return
    }
    onChangePrice(price, total === lineTotal(line) ? null : total)
  }

  const total = effectiveLineTotal(line, state)
  const corrected = total !== lineTotal(line)
  const [helpOpen, setHelpOpen] = useState(false)
  const createInputRef = useRef<HTMLInputElement>(null)
  const parsed = parseInput(createText)
  const previewName = parsed.name.trim()
  const canAssign = radioId != null || previewName.length > 0
  const showPreview =
    previewName.length > 0 &&
    (parsed.brand != null || previewName !== createText.trim())
  const visibleItems =
    userEdited && previewName.length > 0
      ? candidateItems.filter((item) => matchesQuery(item.name, previewName))
      : candidateItems

  return (
    <>
      <SheetBackButton label={backLabel} onClick={onBack} />

      <div className="modal-sheet__body">
        <div className="rss-ticketline">
          <span className="psheet-label">Línea del ticket</span>
          <div className="rss-ticketline__row">
            <span className="rss-ticketline__raw">{line.receipt_name}</span>
            <span className="rss-ticketline__num">
              {quantityDisplay(line)} · {formatAmount(lineTotal(line))}
            </span>
          </div>
        </div>

        <div className="rss-qtyprice">
          <QuantityPriceRow
            id="rss-qty"
            quantity={qtyDraft}
            priceText={priceDraft}
            suffix={deriveUnit(qtyDraft).suffix}
            onQuantityChange={setQtyDraft}
            onPriceChange={setPriceDraft}
            onQuantityBlur={commitQuantity}
            onPriceBlur={commitPrice}
          >
            {onScanLabel && <ScanLabelButton onClick={onScanLabel} />}
            {corrected && (
              <div className="rss-corrected" role="status">
                <span className="rss-corrected__label">
                  Importe corregido{' '}
                  <span className="rss-corrected__paper">
                    · en el ticket{' '}
                    <span className="rss-corrected__num">
                      {formatAmount(lineTotal(line))}
                    </span>
                  </span>
                </span>
                <span className="rss-corrected__value">
                  {formatAmount(total)}
                </span>
              </div>
            )}
          </QuantityPriceRow>
          {deriveUnit(qtyBase).pricePer !== 'KILOGRAM' && (
            <div className="rss-pack">
              <PackFormatField
                key={radioId ?? ''}
                initial={pack}
                price={effectiveUnitPrice(line, state)}
                units={parseQuantityFactor(qtyBase, null)}
                onChange={(next) => {
                  if (next !== undefined) onChangePack(next)
                }}
                foldWhenEmpty
                containers={recentContainers(candidateItems)}
                hasEan={
                  candidateItems.find((it) => it.id === radioId)?.ean != null
                }
                sourceNote={
                  packFromReceipt
                    ? 'Sacado de la línea del ticket. Corrígelo si no es así.'
                    : undefined
                }
              />
            </div>
          )}
        </div>

        <div className="rss-resolve-body">
          <div className="rss-pending">
            <span className="psheet-label">
              {targeted ? 'En esta compra' : 'Pendientes de asignar'} ·{' '}
              {visibleItems.length}
            </span>
            {visibleItems.map((item) => (
              <button
                type="button"
                key={item.id}
                role="radio"
                aria-checked={radioId === item.id}
                className={`rss-pending__row ${radioId === item.id ? 'rss-pending__row--on' : ''}`}
                onClick={() => onSelectRadio(item.id)}
              >
                <span className="rss-radio" aria-hidden="true" />
                <span className="rss-pending__text">
                  <span className="rss-pending__name">{item.name}</span>
                  <span className="rss-pending__sub">
                    {itemSubLabel(item, targeted)}
                  </span>
                </span>
              </button>
            ))}
          </div>

          <div className="rss-create">
            <span className="psheet-label">
              {targeted
                ? 'Si no estaba en esta compra'
                : 'Si no estaba en la lista'}
            </span>
            {showPreview && (
              <div className="rss-create__preview">
                <span className="rss-create__preview-name">{previewName}</span>
                {parsed.brand && (
                  <span className="rss-create__preview-brand">
                    {parsed.brand}
                  </span>
                )}
              </div>
            )}
            {onPickSuggestion && suggestions.length > 0 && (
              <div className="rss-create__suggestions">
                {suggestions.slice(0, 5).map((suggestion) => (
                  <button
                    type="button"
                    key={`${suggestion.name}#${suggestion.brand ?? ''}`}
                    className="rss-create__suggestion"
                    onClick={() => onPickSuggestion(suggestion)}
                  >
                    {suggestion.name}
                    {suggestion.brand && (
                      <span className="rss-create__suggestion-brand">
                        {suggestion.brand}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            <div className="rss-create__bar">
              <ClearField
                label="nombre"
                hasValue={createText.length > 0}
                onClear={() => {
                  onChangeCreateText('')
                  createInputRef.current?.focus()
                }}
              >
                <input
                  ref={createInputRef}
                  className="rss-create__input"
                  type="text"
                  value={createText}
                  maxLength={NAME_MAX_LENGTH}
                  placeholder="Nombre del producto  #marca"
                  aria-label="Nombre del producto"
                  onChange={(e) => onChangeCreateText(e.target.value)}
                />
              </ClearField>
              {onRequestScan && (
                <button
                  type="button"
                  className="rss-create__scan"
                  onClick={onRequestScan}
                  aria-label="Escanear código de barras"
                >
                  <ScanBarcode size={20} />
                </button>
              )}
            </div>
            {scannedCode && radioId == null && parsed.ean == null && (
              <div className="rss-create__code">
                <ScanBarcode size={14} aria-hidden="true" />
                <span className="rss-create__code-value">{scannedCode}</span>
                {onClearScannedCode && (
                  <button
                    type="button"
                    className="rss-create__code-clear"
                    aria-label="Quitar código"
                    onClick={onClearScannedCode}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
            <div className="rss-create__help">
              <button
                type="button"
                className="rss-create__help-link"
                aria-expanded={helpOpen}
                onClick={() => setHelpOpen((open) => !open)}
              >
                ¿Cómo escribir más rápido?
              </button>
            </div>
            {helpOpen && (
              <ul className="rss-create__legend">
                <li>
                  <code>#marca</code>
                  <span>añade la marca</span>
                </li>
                <li>
                  <code>+cantidad</code>
                  <span>añade la cantidad</span>
                </li>
                <li>
                  <code>"comillas"</code>
                  <span>para valores con espacios</span>
                </li>
              </ul>
            )}
          </div>
        </div>
      </div>
      <div className="psheet-foot modal-sheet__foot">
        <PrimaryButton disabled={!canAssign} onClick={onAssign}>
          Asignar
        </PrimaryButton>
      </div>
    </>
  )
}
