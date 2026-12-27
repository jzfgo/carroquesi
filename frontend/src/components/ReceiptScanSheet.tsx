import { useEffect, useState } from 'react'
import { isOnline } from '../lib/connectivity'
import { fittingStore, mappingFits } from '../lib/fieldLimits'
import { formatUnitPrice } from '../lib/formatPrice'
import { formatQuantity } from '../lib/formatQuantity'
import { parseQuantityFactor, type PackFormat } from '../lib/itemCost'
import { parseInput } from '../lib/parseInput'
import {
  effectiveLineTotal,
  effectivePricePer,
  effectiveQuantity,
  effectiveUnitPrice,
  isDiscountLine,
  isNamed,
  QUANTITY_EPSILON,
  resolutionItemId,
  resolutionName,
  withBrandSigil,
  type ItemRef,
  type LineResolution,
  type LineState,
  type ReceiptLine,
} from '../lib/receiptReview'
import { storeOffer, withExtraStore } from '../lib/storeOffer'
import {
  labelAgrees,
  labelPricePerKg,
  labelQuantity,
  reductionFields,
  showsWeightChip,
} from '../lib/weighedLabel'
import type {
  NameMapping,
  NewPurchasedItem,
  PricePatch,
  ReceiptScanResult,
  Suggestion,
} from '../types'
import { BarcodeScanner } from './BarcodeScanner'
import {
  LabelScanFlow,
  type LabelScanPhase,
  type UsedLabel,
} from './LabelScanFlow'
import { NewStoreStep } from './NewStoreStep'
import { ReceiptLineResolveBody } from './ReceiptLineResolveBody'
import { ReceiptReviewBody } from './ReceiptReviewBody'
import './ReceiptScanSheet.css'
import { Sheet } from './Sheet'

export type ReceiptConfirmMeta = {
  receiptDate: string | null
  store: string | null
}

export type ReceiptScanTarget = {
  purchaseId: string
  store: string | null
  date: string | null
  total: number | null
}

interface Props {
  getToken: () => Promise<string>
  showToast: (message: string) => void
  result: ReceiptScanResult
  candidateItems: ItemRef[]
  store: string | null
  target?: ReceiptScanTarget | null
  imageUrl?: string | null
  isPdf?: boolean
  pdfPages?: number | null
  onConfirm: (
    patches: PricePatch[],
    mappings: NameMapping[],
    newItems: NewPurchasedItem[],
    meta: ReceiptConfirmMeta,
  ) => Promise<boolean>
  onClose: () => void
  onReReadReceipt: () => void
  onFetchSuggestions?: (q: string) => Promise<Suggestion[]>
  storeOptions?: string[]
  displayStore?: (raw: string) => string
}

const asTyped = (raw: string) => raw

const PRICE_EPSILON = 0.005

function recordedQuantity(item: ItemRef): string | null {
  return item.purchased_quantity ?? item.quantity
}

function sameQuantity(
  line: ReceiptLine,
  item: ItemRef,
  state?: LineState,
): boolean {
  const pricePer = effectivePricePer(line, state)
  const fromLine = parseQuantityFactor(effectiveQuantity(line, state), pricePer)
  const fromItem = parseQuantityFactor(recordedQuantity(item), pricePer)
  if (fromLine == null || fromItem == null) return fromLine === fromItem
  return Math.abs(fromLine - fromItem) < QUANTITY_EPSILON
}

function targetChange(
  line: ReceiptLine,
  item: ItemRef | undefined,
  state?: LineState,
): 'fill' | 'correct' | 'equal' {
  if (!item || item.price == null) return 'fill'
  const samePrice =
    Math.abs(item.price - effectiveUnitPrice(line, state)) < PRICE_EPSILON
  const samePer = (item.price_per ?? null) === effectivePricePer(line, state)
  return samePrice && samePer && sameQuantity(line, item, state)
    ? 'equal'
    : 'correct'
}

function likelyPartner(
  line: ReceiptLine,
  state: LineState | undefined,
  items: ItemRef[],
): string | null {
  const samePrice = items.filter(
    (item) => targetChange(line, item, state) === 'equal',
  )
  return samePrice.length === 1 ? samePrice[0].id : null
}

function suggestedPartner(line: ReceiptLine, items: ItemRef[]): string | null {
  const id = 'suggested_item_id' in line ? line.suggested_item_id : null
  return items.some((item) => item.id === id) ? id : null
}

function initStates(
  result: ReceiptScanResult,
  target: ReceiptScanTarget | null,
  candidateItems: ItemRef[],
): LineState[] {
  return [
    ...result.matched.map((m): LineState => ({
      included:
        !isDiscountLine(m) &&
        (target == null ||
          targetChange(
            m,
            candidateItems.find((it) => it.id === m.item_id),
          ) !== 'equal'),
      resolution: {
        kind: 'matched',
        itemId: m.item_id,
        itemName: m.item_name,
        brand: null,
      },
    })),
    ...result.unmatched.map((u): LineState => ({
      included: !isDiscountLine(u),
      resolution: { kind: 'unassigned' },
    })),
  ]
}

export default function ReceiptScanSheet({
  getToken,
  showToast,
  result,
  candidateItems,
  store: initialStore,
  target = null,
  imageUrl,
  isPdf = false,
  pdfPages = null,
  onConfirm,
  onClose,
  onReReadReceipt,
  onFetchSuggestions,
  storeOptions = [],
  displayStore = asTyped,
}: Props) {
  const allLines: ReceiptLine[] = [...result.matched, ...result.unmatched]
  const targeted = target != null
  const targetStore = fittingStore(target?.store)

  const [lineStates, setLineStates] = useState<LineState[]>(() =>
    initStates(result, target, candidateItems),
  )
  const [submitted, setSubmitted] = useState(false)
  const [receiptDate, setReceiptDate] = useState<string | null>(
    target?.date ?? result.receipt_date ?? null,
  )
  const [store, setStore] = useState<string | null>(
    targetStore ?? fittingStore(initialStore),
  )

  const [extraStores, setExtraStores] = useState<string[]>([])
  const [addingStore, setAddingStore] = useState(false)
  const [resolvingIndex, setResolvingIndex] = useState<number | null>(null)
  const [resolveRadioId, setResolveRadioId] = useState<string | null>(null)
  const [resolveText, setResolveText] = useState('')
  const [resolveEan, setResolveEan] = useState<string | null>(null)
  const [resolveDirty, setResolveDirty] = useState(false)
  const [resolveSuggestions, setResolveSuggestions] = useState<Suggestion[]>([])
  const [labelScan, setLabelScan] = useState<{
    index: number
    from: 'review' | 'resolve'
    phase: LabelScanPhase
  } | null>(null)
  const [barcodeScanning, setBarcodeScanning] = useState(false)

  useEffect(() => {
    if (resolvingIndex == null || !resolveDirty || !onFetchSuggestions) return
    const q = parseInput(resolveText).name.trim()
    let stale = false
    const timer = setTimeout(
      async () => {
        if (q.length < 2) {
          setResolveSuggestions([])
          return
        }
        const found = await onFetchSuggestions(q).catch(() => [])
        if (!stale) setResolveSuggestions(found)
      },
      q.length < 2 ? 0 : 300,
    )
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [resolveText, resolveDirty, resolvingIndex, onFetchSuggestions])

  const includedCount = lineStates.filter((ls) => ls.included).length
  const reviewTitle = targeted
    ? 'Añadir ticket a esta compra'
    : 'Revisar ticket'
  const namedMissing = lineStates.some(
    (ls) => ls.included && !isNamed(ls.resolution),
  )

  const lineSum = allLines.reduce(
    (sum, line, i) => sum + effectiveLineTotal(line, lineStates[i]),
    0,
  )
  const savedSum = lineStates.reduce(
    (sum, ls, i) =>
      ls.included ? sum + effectiveLineTotal(allLines[i], ls) : sum,
    0,
  )
  const receiptTotal = result.receipt_total ?? null
  const cuadreDiff = receiptTotal != null ? lineSum - receiptTotal : null

  const canSave =
    includedCount > 0 &&
    receiptDate != null &&
    store != null &&
    !namedMissing &&
    !submitted

  const linkedItemIds = new Set(
    lineStates.map((ls) => resolutionItemId(ls.resolution)).filter(Boolean),
  )
  function availableItems(currentIndex: number): ItemRef[] {
    const current = resolutionItemId(lineStates[currentIndex]?.resolution)
    return candidateItems.filter(
      (item) => !linkedItemIds.has(item.id) || item.id === current,
    )
  }

  function setResolution(index: number, resolution: LineResolution) {
    setLineStates((prev) =>
      prev.map((ls, i) => (i === index ? { ...ls, resolution } : ls)),
    )
  }

  function toggleInclude(index: number) {
    if (isDiscountLine(allLines[index])) return
    setLineStates((prev) =>
      prev.map((ls, i) =>
        i === index ? { ...ls, included: !ls.included } : ls,
      ),
    )
  }

  function setAll(included: boolean) {
    setLineStates((prev) =>
      prev.map((ls, i) => ({
        ...ls,
        included: included && !isDiscountLine(allLines[i]),
      })),
    )
  }

  function setLinePrice(index: number, price: number, total: number | null) {
    setLineStates((prev) =>
      prev.map((ls, i) =>
        i === index ? { ...ls, unitPrice: price, lineTotal: total } : ls,
      ),
    )
  }

  function setLineQuantity(index: number, value: string | null) {
    setLineStates((prev) =>
      prev.map((ls, i) =>
        i === index ? { ...ls, quantity: value, unitPrice: null } : ls,
      ),
    )
  }

  function setLinePack(
    index: number,
    pack: PackFormat | null,
    packFor: string | null,
  ) {
    setLineStates((prev) =>
      prev.map((ls, i) => (i === index ? { ...ls, pack, packFor } : ls)),
    )
  }

  function packTarget(): string | null {
    return resolveRadioId
  }

  function typedPack(
    ls: LineState,
    target: string | null,
  ): PackFormat | null | undefined {
    return ls.pack !== undefined && (ls.packFor ?? null) === target
      ? ls.pack
      : undefined
  }

  function linePack(
    ls: LineState,
    target: string | null,
    line: ReceiptLine,
  ): PackFormat | null {
    const typed = typedPack(ls, target)
    if (typed !== undefined) return typed
    const own =
      target == null
        ? null
        : candidateItems.find((it) => it.id === target)?.pack
    return own ?? line.pack ?? null
  }

  function packIsRead(
    ls: LineState,
    target: string | null,
    line: ReceiptLine,
  ): boolean {
    if (typedPack(ls, target) !== undefined) return false
    const own =
      target == null
        ? null
        : candidateItems.find((it) => it.id === target)?.pack
    return own == null && line.pack != null
  }

  function lineProduct(ls: LineState): {
    ean: string | null
    boughtByWeight: boolean
  } {
    const r = ls.resolution
    if (r.kind === 'matched' || r.kind === 'linked') {
      const item = candidateItems.find((it) => it.id === r.itemId)
      return {
        ean: item?.ean ?? null,
        boughtByWeight: item?.bought_by_weight ?? false,
      }
    }
    if (r.kind === 'created') return { ean: r.ean, boughtByWeight: false }
    return { ean: null, boughtByWeight: false }
  }

  const weightChips = lineStates.map(
    (ls, i) =>
      ls.included &&
      !isDiscountLine(allLines[i]) &&
      showsWeightChip({
        store,
        quantity: effectiveQuantity(allLines[i], ls),
        ...lineProduct(ls),
      }),
  )

  function startLabelScan(index: number, from: 'review' | 'resolve') {
    if (!isOnline()) {
      showToast('Sin conexión')
      return
    }
    setLabelScan({ index, from, phase: 'scanning' })
  }

  function endLabelScan() {
    if (labelScan?.from === 'review') setResolvingIndex(null)
    setLabelScan(null)
  }

  function applyLabel(index: number, { code, label, priceBefore }: UsedLabel) {
    setLineStates((prev) =>
      prev.map((ls, i) =>
        i === index
          ? {
              ...ls,
              quantity: labelQuantity(label.weight_g!),
              unitPrice: labelAgrees(label, effectiveLineTotal(allLines[i], ls))
                ? labelPricePerKg(label)
                : null,
              label: {
                code,
                article: label.article,
                reduced: label.reduced === true,
                priceBefore,
              },
            }
          : ls,
      ),
    )
    endLabelScan()
  }

  function labelUsedOn(code: string, index: number): string | null {
    const other = lineStates.findIndex(
      (ls, i) => i !== index && ls.included && ls.label?.code === code,
    )
    if (other < 0) return null
    return (
      resolutionName(lineStates[other].resolution) ??
      allLines[other].receipt_name
    )
  }

  function openResolve(index: number) {
    if (isDiscountLine(allLines[index])) return
    const r = lineStates[index].resolution
    if (r.kind === 'linked' || r.kind === 'matched') {
      setResolveRadioId(r.itemId)
      setResolveText('')
      setResolveEan(null)
    } else if (r.kind === 'created') {
      setResolveRadioId(null)
      setResolveText(withBrandSigil(r.name, r.brand))
      setResolveEan(r.ean)
    } else {
      const candidates = availableItems(index)
      const partner =
        (targeted
          ? likelyPartner(allLines[index], lineStates[index], candidates)
          : null) ?? suggestedPartner(allLines[index], candidates)
      setResolveRadioId(partner)
      setResolveText(partner ? '' : allLines[index].receipt_name)
      setResolveEan(null)
    }
    setResolveDirty(false)
    setResolveSuggestions([])
    setResolvingIndex(index)
  }

  function pickSuggestion(suggestion: Suggestion) {
    setResolveRadioId(null)
    setResolveText(withBrandSigil(suggestion.name, suggestion.brand))
    setResolveDirty(false)
    setResolveSuggestions([])
  }

  function assign() {
    if (resolvingIndex == null) return
    if (resolveRadioId) {
      const item = candidateItems.find((it) => it.id === resolveRadioId)
      if (item) {
        setResolution(resolvingIndex, {
          kind: 'linked',
          itemId: item.id,
          itemName: item.name,
          brand: item.brand,
        })
      }
    } else {
      const parsed = parseInput(resolveText)
      const name = parsed.name.trim()
      if (!name) return
      setResolution(resolvingIndex, {
        kind: 'created',
        name,
        brand: parsed.brand,
        ean: parsed.ean ?? resolveEan,
      })
    }
    setResolvingIndex(null)
  }

  async function handleConfirm() {
    if (!canSave) return
    setSubmitted(true)

    const patches: PricePatch[] = []
    const newItems: NewPurchasedItem[] = []
    const mappings: NameMapping[] = []

    lineStates.forEach((ls, i) => {
      if (!ls.included) return
      const line = allLines[i]
      const quantity = effectiveQuantity(line, ls)
      const pricePer = effectivePricePer(line, ls)
      const r = ls.resolution
      const price = effectiveUnitPrice(line, ls)
      const reduction = ls.label
        ? reductionFields(ls.label, price, pricePer)
        : null
      const read = pricePer === 'KILOGRAM' ? null : (line.pack ?? null)
      if (r.kind === 'matched' || r.kind === 'linked') {
        patches.push({
          item_id: r.itemId,
          price,
          price_per: pricePer,
          store,
          quantity,
          article: ls.label?.article ?? null,
          ...(typedPack(ls, r.itemId) !== undefined
            ? { pack: typedPack(ls, r.itemId) }
            : {}),
          read_pack: read,
          ...reduction,
        })
      } else if (r.kind === 'created') {
        newItems.push({
          name: r.name,
          brand: r.brand,
          ean: r.ean,
          price,
          price_per: pricePer,
          store,
          quantity,
          article: ls.label?.article ?? null,
          pack: typedPack(ls, null) ?? null,
          read_pack: typedPack(ls, null) === undefined ? read : null,
          ...(reduction ?? { reduced: false }),
        })
      }
      const itemName = resolutionName(r)
      if (itemName && store) {
        const mapping: NameMapping = {
          store,
          receipt_name: line.receipt_name,
          item_name: itemName,
          item_brand: null,
        }
        if (mappingFits(mapping)) mappings.push(mapping)
      }
    })

    try {
      const ok = await onConfirm(patches, mappings, newItems, {
        receiptDate,
        store,
      })
      if (!ok) setSubmitted(false)
    } catch {
      setSubmitted(false)
    }
  }

  const resolving = resolvingIndex != null

  const changeNotes = targeted
    ? allLines.map((line, i) => {
        const r = lineStates[i].resolution
        if (r.kind === 'matched' || r.kind === 'linked') {
          const item = candidateItems.find((it) => it.id === r.itemId)
          if (!item || item.price == null) return 'completa el precio'
          if (targetChange(line, item, lineStates[i]) === 'equal') {
            return 'sin cambios'
          }
          const samePrice =
            Math.abs(item.price - effectiveUnitPrice(line, lineStates[i])) <
              PRICE_EPSILON &&
            (item.price_per ?? null) === effectivePricePer(line, lineStates[i])
          if (!samePrice)
            return `era ${formatUnitPrice(item.price, item.price_per, true)}`
          const recorded = recordedQuantity(item)
          if (recorded != null) return `era ${formatQuantity(recorded)}`
          return item.price_per === 'KILOGRAM' ? 'completa el peso' : 'era 1 UD'
        }
        if (r.kind === 'created') return 'línea nueva en esta compra'
        return null
      })
    : undefined

  return (
    <Sheet
      className="rss"
      step={
        labelScan
          ? `label-${labelScan.phase}`
          : addingStore
            ? 'store'
            : resolving
              ? `resolve-${resolvingIndex}`
              : 'review'
      }
      label={
        labelScan
          ? 'Etiqueta de peso'
          : addingStore
            ? 'Nueva tienda'
            : resolving
              ? 'Resolver una línea'
              : targeted
                ? 'Añadir ticket a esta compra'
                : 'Revisar ticket'
      }
      onClose={onClose}
      guard={!submitted}
      onDismiss={
        barcodeScanning
          ? () => setBarcodeScanning(false)
          : labelScan
            ? endLabelScan
            : addingStore
              ? () => setAddingStore(false)
              : resolving
                ? () => setResolvingIndex(null)
                : undefined
      }
    >
      {labelScan ? (
        <LabelScanFlow
          getToken={getToken}
          store={store}
          lineName={
            resolutionName(lineStates[labelScan.index].resolution) ??
            allLines[labelScan.index].receipt_name
          }
          lineTotal={effectiveLineTotal(
            allLines[labelScan.index],
            lineStates[labelScan.index],
          )}
          usedOn={(code) => labelUsedOn(code, labelScan.index)}
          showToast={showToast}
          onUse={(used) => applyLabel(labelScan.index, used)}
          onManual={() => {
            const { index, from } = labelScan
            setLabelScan(null)
            if (from === 'review') openResolve(index)
          }}
          onCancel={endLabelScan}
          onPhaseChange={(phase) =>
            setLabelScan((s) => (s ? { ...s, phase } : s))
          }
        />
      ) : addingStore ? (
        <NewStoreStep
          backLabel={reviewTitle}
          onBack={() => setAddingStore(false)}
          onConfirm={(added) => {
            setExtraStores((xs) => withExtraStore(xs, added))
            setStore(added)
            setAddingStore(false)
          }}
        />
      ) : resolving ? (
        <ReceiptLineResolveBody
          line={allLines[resolvingIndex]}
          candidateItems={availableItems(resolvingIndex)}
          backLabel={reviewTitle}
          targeted={targeted}
          radioId={resolveRadioId}
          createText={resolveText}
          userEdited={resolveDirty}
          suggestions={resolveSuggestions}
          onPickSuggestion={onFetchSuggestions ? pickSuggestion : undefined}
          onSelectRadio={(id) => {
            setResolveRadioId(id)
          }}
          onChangeCreateText={(text) => {
            setResolveRadioId(null)
            setResolveText(text)
            setResolveDirty(true)
          }}
          onRequestScan={() => setBarcodeScanning(true)}
          scannedCode={resolveEan}
          onClearScannedCode={() => setResolveEan(null)}
          onAssign={assign}
          onBack={() => setResolvingIndex(null)}
          state={lineStates[resolvingIndex]}
          onChangeQuantity={(value) => setLineQuantity(resolvingIndex, value)}
          pack={linePack(
            lineStates[resolvingIndex],
            packTarget(),
            allLines[resolvingIndex],
          )}
          packFromReceipt={packIsRead(
            lineStates[resolvingIndex],
            packTarget(),
            allLines[resolvingIndex],
          )}
          onChangePack={(pack) =>
            setLinePack(resolvingIndex, pack, packTarget())
          }
          onChangePrice={(price, total) =>
            setLinePrice(resolvingIndex, price, total)
          }
          onScanLabel={() => startLabelScan(resolvingIndex, 'resolve')}
        />
      ) : (
        <ReceiptReviewBody
          lines={allLines}
          lineStates={lineStates}
          store={store}
          receiptDate={receiptDate}
          targeted={targeted}
          dateLocked={targeted}
          storeLocked={targetStore != null}
          changeNotes={changeNotes}
          priorTotal={target?.total ?? null}
          imageUrl={imageUrl}
          isPdf={isPdf}
          pdfPages={pdfPages}
          storeOptions={storeOffer(
            [
              initialStore,
              ...candidateItems.flatMap((item) => item.stores),
              ...storeOptions,
              ...extraStores,
            ],
            displayStore,
          )}
          lineSum={lineSum}
          savedSum={savedSum}
          receiptTotal={receiptTotal}
          cuadreDiff={cuadreDiff}
          includedCount={includedCount}
          canSave={canSave}
          onToggleInclude={toggleInclude}
          onSetAll={setAll}
          onOpenResolve={openResolve}
          weightChips={weightChips}
          onScanLabel={(index) => startLabelScan(index, 'review')}
          onChangeDate={setReceiptDate}
          onChangeStore={setStore}
          onAddStore={() => setAddingStore(true)}
          onReReadReceipt={onReReadReceipt}
          onConfirm={handleConfirm}
        />
      )}
      {barcodeScanning && (
        <BarcodeScanner
          getToken={getToken}
          onResult={(product) => {
            setBarcodeScanning(false)
            setResolveRadioId(null)
            setResolveText(withBrandSigil(product.name ?? '', product.brand))
            setResolveEan(product.ean)
            setResolveDirty(false)
            setResolveSuggestions([])
          }}
          onNotFound={() => {
            setBarcodeScanning(false)
            showToast('Producto no encontrado')
          }}
          onError={(message) => {
            setBarcodeScanning(false)
            showToast(message)
          }}
          onClose={() => setBarcodeScanning(false)}
        />
      )}
    </Sheet>
  )
}
