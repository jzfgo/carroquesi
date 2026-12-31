import { Check, Plus, Receipt } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  closePurchase,
  getPriceHistory,
  getPurchaseItems,
  updateItem,
} from '../lib/api'
import { isOnline } from '../lib/connectivity'
import { formatUnitPrice } from '../lib/formatPrice'
import { parseQuantityFactor } from '../lib/itemCost'
import { fromTheName, samePack } from '../lib/packFormat'
import { todayInputValue } from '../lib/receiptDate'
import { storeKey } from '../lib/storeKey'
import { storeOffer, withExtraStore } from '../lib/storeOffer'
import {
  labelPricePerKg,
  labelQuantity,
  reductionFields,
  showsWeightChip,
} from '../lib/weighedLabel'
import type { ListItem, PurchaseLine } from '../types'
import { AdjustProductSheet, type DraftLine } from './AdjustProductSheet'
import './CloseTripSheet.css'
import {
  LabelScanFlow,
  type LabelScanPhase,
  type UsedLabel,
} from './LabelScanFlow'
import { NewStoreStep } from './NewStoreStep'
import {
  DatePill,
  MissingToSaveNotice,
  PurchaseAmount,
  PurchaseHelp,
  PurchaseRow,
  PurchaseSheetHead,
  PurchaseTable,
  PurchaseTableHead,
  PurchaseTotal,
  SavePurchaseButton,
  SecondaryButton,
  StorePill,
} from './PurchaseSheetParts'
import { Sheet } from './Sheet'
import { WeightChip } from './WeightChip'

interface Props {
  listId: string
  getToken: () => Promise<string>
  purchaseId?: string
  initialDate?: string
  cartItems?: ListItem[]
  containers?: string[]
  storeOptions?: string[]
  displayStore: (raw: string) => string
  onClose: () => void
  showToast: (message: string) => void
  onDone: () => void
  onScanReceipt?: () => void
}

function sameLine(a: DraftLine, b: DraftLine): boolean {
  return (
    a.item_id === b.item_id &&
    a.name === b.name &&
    a.brand === b.brand &&
    a.quantity === b.quantity &&
    a.price === b.price &&
    a.price_per === b.price_per &&
    a.included === b.included &&
    a.ean === b.ean &&
    a.bought_by_weight === b.bought_by_weight &&
    a.label === b.label &&
    samePack(a.pack, b.pack) &&
    !!a.packEdited === !!b.packEdited &&
    !!a.packUndone === !!b.packUndone
  )
}

function sameLines(a: DraftLine[], b: DraftLine[]): boolean {
  return a.length === b.length && a.every((line, i) => sameLine(line, b[i]))
}

function toDraft(item: ListItem): DraftLine {
  return {
    item_id: item.id,
    name: item.name,
    brand: item.brand,
    quantity: item.purchased_quantity ?? item.quantity,
    price: item.price,
    price_per: (item.price_per as 'KILOGRAM' | null) ?? null,
    included: true,
    suggested: null,
    ean: item.ean,
    bought_by_weight: item.bought_by_weight,
    label: null,
    pack: item.pack ?? null,
    packFromName: fromTheName(item),
    nameAsEntered: item.name_as_entered ?? null,
  }
}

function reductionOf(l: DraftLine) {
  return l.label
    ? reductionFields(l.label, l.price, l.price_per)
    : { reduced: false, price_before: null }
}

function lineTotal(
  line: DraftLine,
): { value: number; confirmed: boolean } | null {
  if (line.price != null) {
    const f = parseQuantityFactor(line.quantity, line.price_per)
    return f != null ? { value: line.price * f, confirmed: true } : null
  }
  if (line.suggested != null) {
    const f = parseQuantityFactor(line.quantity, line.suggested.price_per)
    return f != null
      ? { value: line.suggested.price * f, confirmed: false }
      : null
  }
  return null
}

export function CloseTripSheet({
  listId,
  getToken,
  purchaseId,
  initialDate,
  cartItems,
  containers = [],
  storeOptions = [],
  displayStore,
  onClose,
  showToast,
  onDone,
  onScanReceipt,
}: Props) {
  const [lines, setLines] = useState<DraftLine[]>(() =>
    cartItems ? cartItems.map(toDraft) : [],
  )
  const [loadedLines, setLoadedLines] = useState(lines)
  const [store, setStore] = useState('')
  const [extraStores, setExtraStores] = useState<string[]>([])
  const [storeSubsheet, setStoreSubsheet] = useState(false)
  const [date, setDate] = useState(initialDate ?? todayInputValue())
  const [startDate] = useState(date)
  const [editing, setEditing] = useState<
    (({ index: number } | { add: true }) & { draft?: DraftLine }) | null
  >(null)
  const [saving, setSaving] = useState(false)
  const [histories, setHistories] = useState<
    Record<
      string,
      {
        amount: number | null
        price_per: 'KILOGRAM' | null
        store: string | null
        is_sin_precio: boolean
        reduced: boolean
      }[]
    >
  >({})
  const [labelScan, setLabelScan] = useState<
    | { from: 'table'; index: number; phase: LabelScanPhase }
    | {
        from: 'adjust'
        draft: DraftLine
        dirty: boolean
        phase: LabelScanPhase
      }
    | null
  >(null)
  const [editorKey, setEditorKey] = useState(0)
  const [adjustDirty, setAdjustDirty] = useState(false)
  const [dropped, setDropped] = useState<string[]>([])

  useEffect(() => {
    if (!purchaseId) return
    let cancelled = false
    getPurchaseItems(getToken, listId, purchaseId).then((items) => {
      if (cancelled) return
      const loaded = items.map(toDraft)
      setLines(loaded)
      setLoadedLines(loaded)
    })
    return () => {
      cancelled = true
    }
  }, [purchaseId, getToken, listId])

  const stores = useMemo(
    () =>
      storeOffer(
        [
          ...(cartItems ?? []).flatMap((i) => [...i.stores, i.price_store]),
          ...storeOptions,
          ...extraStores,
        ],
        displayStore,
      ),
    [cartItems, storeOptions, extraStores, displayStore],
  )

  const selectedStore = store || stores[0] || ''

  const confirmNewStore = (v: string) => {
    setExtraStores((xs) => withExtraStore(xs, v))
    setStore(v)
    setStoreSubsheet(false)
  }

  useEffect(() => {
    let cancelled = false
    for (const line of lines) {
      if (!line.item_id || histories[line.item_id]) continue
      getPriceHistory(getToken, listId, line.item_id)
        .then((r) => {
          if (!cancelled)
            setHistories((h) => ({
              ...h,
              [line.item_id!]: r.entries.filter((e) => e.own),
            }))
        })
        .catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [lines, getToken, listId, histories])

  const withSuggestions = useMemo(() => {
    if (selectedStore === '') return lines
    const key = storeKey(selectedStore)
    return lines.map((line) => {
      if (!line.item_id || line.price != null) return line
      const entries = histories[line.item_id]
      if (!entries) return { ...line, suggested: null }
      const hit = entries.find(
        (e) =>
          !e.is_sin_precio &&
          !e.reduced &&
          e.amount != null &&
          e.store &&
          storeKey(e.store) === key,
      )
      return {
        ...line,
        suggested: hit
          ? { price: hit.amount!, price_per: hit.price_per }
          : null,
      }
    })
  }, [lines, histories, selectedStore])

  const included = withSuggestions.filter((l) => l.included)
  const total = included.reduce((sum, l) => {
    const t = lineTotal(l)
    return sum + (t && t.confirmed ? t.value : 0)
  }, 0)
  const suggestedCount = included.filter(
    (l) => l.price == null && l.suggested != null,
  ).length

  const hasUnpriced = included.some((l) => lineTotal(l) == null)
  const hasUnconfirmed = included.some((l) => lineTotal(l)?.confirmed === false)

  const confirmAllSuggested = () => {
    setLines((prev) =>
      prev.map((line, i) => {
        const s = withSuggestions[i].suggested
        return line.price == null && s != null
          ? { ...line, price: s.price, price_per: s.price_per }
          : line
      }),
    )
  }

  const closeEditor = () => {
    setEditing(null)
    setAdjustDirty(false)
  }

  const applyEdit = (edited: DraftLine) => {
    if (editing && 'index' in editing) {
      setLines((prev) => prev.map((l, i) => (i === editing.index ? edited : l)))
    } else {
      setLines((prev) => [...prev, edited])
    }
    closeEditor()
  }

  const removeEditing = () => {
    if (editing && 'index' in editing) {
      const line = lines[editing.index]
      if (line.item_id) setDropped((d) => [...d, line.item_id!])
      setLines((prev) => prev.filter((_, i) => i !== editing.index))
    }
    closeEditor()
  }

  const editorDraft: DraftLine | null = editing?.draft
    ? editing.draft
    : editing && 'index' in editing
      ? withSuggestions[editing.index]
      : editing && 'add' in editing
        ? {
            item_id: null,
            name: '',
            brand: null,
            quantity: null,
            price: null,
            price_per: null,
            included: true,
            suggested: null,
            ean: null,
            bought_by_weight: false,
            label: null,
            pack: null,
          }
        : null

  function startLabelScan(index: number) {
    if (!isOnline()) {
      showToast('Sin conexión')
      return
    }
    setLabelScan({ from: 'table', index, phase: 'scanning' })
  }

  function scanFromEditor(draft: DraftLine) {
    if (!isOnline()) {
      showToast('Sin conexión')
      return
    }
    setLabelScan({
      from: 'adjust',
      draft,
      dirty: adjustDirty,
      phase: 'scanning',
    })
  }

  function endLabelScan(draft?: DraftLine) {
    if (labelScan?.from === 'adjust' && editing && (draft || labelScan.dirty)) {
      setEditing({ ...editing, draft: draft ?? labelScan.draft })
      setEditorKey((k) => k + 1)
    }
    setLabelScan(null)
  }

  function withLabel(
    l: DraftLine,
    { code, label, priceBefore }: UsedLabel,
  ): DraftLine {
    return {
      ...l,
      quantity: labelQuantity(label.weight_g!),
      price: labelPricePerKg(label),
      price_per: 'KILOGRAM',
      label: {
        code,
        article: label.article,
        reduced: label.reduced === true,
        priceBefore,
      },
    }
  }

  function applyLabel(used: UsedLabel) {
    if (labelScan?.from === 'adjust') {
      endLabelScan(withLabel(labelScan.draft, used))
      return
    }
    const index = labelScan!.index
    setLines((prev) =>
      prev.map((l, i) => (i === index ? withLabel(l, used) : l)),
    )
    endLabelScan()
  }

  const scanIndex =
    labelScan?.from === 'table'
      ? labelScan.index
      : editing && 'index' in editing
        ? editing.index
        : -1

  function labelUsedOn(code: string): string | null {
    const other = lines.find(
      (l, i) => i !== scanIndex && l.included && l.label?.code === code,
    )
    return other ? other.name || 'Producto nuevo' : null
  }

  const save = async () => {
    setSaving(true)
    try {
      const claimed = included.filter((l) => l.item_id)
      const body = {
        store: selectedStore,
        date,
        ...(purchaseId ? { purchase_id: purchaseId } : {}),
        lines: claimed.map((l): PurchaseLine => ({
          item_id: l.item_id!,
          price: l.price,
          price_per: l.price_per,
          quantity: l.quantity,
          name: l.name,
          brand: l.brand,
          article: l.label?.article ?? null,
          ...(l.packEdited ? { pack: l.pack } : {}),
          undo_pack_from_name: !!l.packUndone,
          ...reductionOf(l),
        })),
        new_items: included
          .filter((l) => !l.item_id)
          .map((l) => ({
            name: l.name,
            brand: l.brand,
            quantity: l.quantity,
            price: l.price,
            price_per: l.price_per,
            article: l.label?.article ?? null,
            pack: l.pack,
            ...reductionOf(l),
          })),
      }
      await closePurchase(getToken, listId, body)
      for (const id of dropped) {
        await updateItem(getToken, listId, id, { purchased: false }).catch(
          () => {},
        )
      }
      onDone()
    } finally {
      setSaving(false)
    }
  }

  const step: 'label' | 'adjust' | 'store' | 'table' = labelScan
    ? 'label'
    : editorDraft
      ? 'adjust'
      : storeSubsheet
        ? 'store'
        : 'table'
  const sheetStep = labelScan ? `label-${labelScan.phase}` : step
  return (
    <Sheet
      className={`close-sheet${step !== 'table' ? ' close-sheet--editing' : ''}`}
      step={sheetStep}
      onClose={onClose}
      guard={
        !sameLines(lines, loadedLines) ||
        store !== '' ||
        extraStores.length > 0 ||
        date !== startDate
      }
      stepGuard={
        step === 'adjust' && (adjustDirty || editing?.draft !== undefined)
      }
      onDismiss={
        step === 'label'
          ? () => endLabelScan()
          : step === 'adjust'
            ? closeEditor
            : step === 'store'
              ? () => setStoreSubsheet(false)
              : undefined
      }
      label={
        step === 'label'
          ? 'Etiqueta de peso'
          : step === 'adjust'
            ? 'Ajustar producto'
            : step === 'store'
              ? 'Nueva tienda'
              : 'Cerrar compra'
      }
    >
      {step === 'label' ? (
        <LabelScanFlow
          getToken={getToken}
          store={selectedStore || null}
          lineName={
            (labelScan!.from === 'adjust'
              ? labelScan!.draft.name
              : lines[labelScan!.index].name) || 'Producto nuevo'
          }
          lineTotal={null}
          usedOn={labelUsedOn}
          showToast={showToast}
          onUse={applyLabel}
          onManual={() => {
            if (labelScan!.from === 'table') {
              setEditing({ index: labelScan!.index })
            }
            endLabelScan()
          }}
          onCancel={() => endLabelScan()}
          onPhaseChange={(phase) =>
            setLabelScan((s) => (s ? { ...s, phase } : s))
          }
        />
      ) : step === 'adjust' ? (
        <AdjustProductSheet
          key={editorKey}
          line={editorDraft!}
          onScanLabel={scanFromEditor}
          isNew={!!editing && 'add' in editing}
          onDone={applyEdit}
          onRemove={removeEditing}
          onBack={closeEditor}
          onDirtyChange={setAdjustDirty}
          containers={containers}
        />
      ) : step === 'store' ? (
        <NewStoreStep
          backLabel="Cerrar compra"
          onBack={() => setStoreSubsheet(false)}
          onConfirm={confirmNewStore}
        />
      ) : (
        <div className="close-sheet__view modal-sheet__view">
          <PurchaseSheetHead title="Cerrar compra">
            <StorePill
              options={stores}
              value={selectedStore}
              onSelect={setStore}
              onAddNew={() => setStoreSubsheet(true)}
            />
            <DatePill value={date} onChange={(day) => day && setDate(day)} />
          </PurchaseSheetHead>

          <PurchaseTable className="close-sheet__table modal-sheet__body">
            <PurchaseTableHead count={included.length} />

            {withSuggestions.map((line, index) => {
              if (!line.included) return null
              const t = lineTotal(line)
              const chip = showsWeightChip({
                store: selectedStore,
                quantity: line.quantity,
                ean: line.ean,
                boughtByWeight: line.bought_by_weight,
              })
              return (
                <PurchaseRow
                  key={line.item_id ?? `new-${index}`}
                  onOpen={() => setEditing({ index })}
                  openVerb="Ajustar"
                  product={
                    <>
                      <span className="close-row__name">{line.name}</span>
                      {line.label && line.price != null && (
                        <span className="close-row__sub">
                          {formatUnitPrice(line.price, 'KILOGRAM')} · de la
                          etiqueta
                        </span>
                      )}
                      {!line.item_id && (
                        <span className="close-row__sub">
                          no estaba en la lista
                        </span>
                      )}
                    </>
                  }
                  qty={chip ? '' : (line.quantity ?? '')}
                  amount={
                    <PurchaseAmount
                      value={t?.value ?? null}
                      suggested={t != null && !t.confirmed}
                    />
                  }
                  chip={
                    chip && (
                      <WeightChip
                        lineName={line.name}
                        onClick={() => startLabelScan(index)}
                      />
                    )
                  }
                />
              )
            })}

            {suggestedCount > 0 && (
              <button
                type="button"
                className="close-action"
                onClick={confirmAllSuggested}
              >
                <span className="close-action__label">
                  Confirmar{' '}
                  {suggestedCount === 1
                    ? 'el precio sugerido'
                    : `los ${suggestedCount} precios sugeridos`}
                </span>
                <span className="close-action__disc close-action__disc--fill">
                  <Check size={15} strokeWidth={2.6} aria-hidden />
                </span>
              </button>
            )}

            <button
              type="button"
              className="close-action"
              onClick={() => setEditing({ add: true })}
            >
              <span className="close-action__label">Añadir producto</span>
              <span className="close-action__disc close-action__disc--ghost">
                <Plus size={15} aria-hidden />
              </span>
            </button>

            <PurchaseTotal value={total} />
            {hasUnpriced && (
              <PurchaseHelp>
                Lo que dejes sin precio se guarda como comprado, sin inventar el
                importe.
              </PurchaseHelp>
            )}
            {hasUnconfirmed && (
              <PurchaseHelp>
                Los importes en discontinuo son precios de la última compra: no
                cuentan hasta que los confirmas.
              </PurchaseHelp>
            )}
          </PurchaseTable>

          <div className="psheet-foot modal-sheet__foot">
            <MissingToSaveNotice
              store={selectedStore === ''}
              date={false}
              unnamedLines={0}
              nothingToSave={included.some((l) => l.item_id) ? null : 'cart'}
            />
            <SavePurchaseButton
              sum={total}
              saving={saving}
              onClick={save}
              disabled={
                saving ||
                selectedStore === '' ||
                included.filter((l) => l.item_id).length === 0
              }
            />
            {onScanReceipt && (
              <SecondaryButton onClick={onScanReceipt}>
                <Receipt size={16} aria-hidden /> Escanear el ticket en su lugar
              </SecondaryButton>
            )}
          </div>
        </div>
      )}
    </Sheet>
  )
}
