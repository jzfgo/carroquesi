import {
  Check,
  ChevronRight,
  Lightbulb,
  RotateCcw,
  ScanBarcode,
  Sparkles,
  Tag,
  X,
} from 'lucide-react'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ApiError, getBarcode, getPriceHistory } from '../lib/api'
import {
  type Catalogue,
  type CatalogueField,
  differingFields,
} from '../lib/catalogueSuggestions'
import { loadCategories, matchesCategory } from '../lib/categories'
import { recentContainers } from '../lib/containers'
import { defaultPriceStore } from '../lib/defaultPriceStore'
import { foldText } from '../lib/foldText'
import { formatAmount, formatUnitPrice, savedPercent } from '../lib/formatPrice'
import {
  type PackFormat,
  parseQuantityFactor,
  unitPrice,
} from '../lib/itemCost'
import { withOwnBrandStore } from '../lib/ownBrands'
import {
  formatPack,
  fromACode,
  fromTheName,
  hasSize,
  samePack,
} from '../lib/packFormat'
import { FIELD_SIGILS } from '../lib/parseInput'
import { formatChartDate, PriceBand } from '../lib/priceChart'
import { normalizeEntries } from '../lib/priceNormalization'
import { buildRastroSegments } from '../lib/rastro'
import { compareServerInstants } from '../lib/serverInstant'
import type {
  CategoryRead,
  ListItem,
  Member,
  PackSource,
  PriceEntry,
} from '../types'
import { CameraScanner } from './CameraScanner'
import { ClearField } from './ClearField'
import './ItemFichaSheet.css'
import LogPurchaseForm from './LogPurchaseForm'
import { PackFormatField } from './PackFormatField'
import { PriceHistoryBlock } from './PriceHistoryBlock'
import { Sheet, type SheetHandle } from './Sheet'
import { StoreEditor } from './StoreEditor'
import { TagEditor } from './TagEditor'

type SubState =
  | 'main'
  | 'rename'
  | 'brand'
  | 'quantity'
  | 'format'
  | 'stores'
  | 'code'
  | 'confirm-code'
  | 'price'
  | 'category'

export interface ItemDraft {
  name?: string
  brand?: string | null
  quantity?: string | null
  stores?: string[]
  pack?: PackFormat | null
  pack_source?: PackSource
  undo_pack_from_name?: boolean
  ean?: string | null
  category?: string
}

export interface FichaToast {
  lead?: string
  message: string
}

interface Props {
  item: ListItem
  members: Map<string, Member>
  displayStore: (raw: string) => string
  getToken: () => Promise<string>
  listId: string
  listItems: ListItem[]
  purchased?: boolean
  onSave: (patch: ItemDraft) => Promise<ListItem | null>
  onSavePrice?: (
    amount: number,
    pricePer: 'KILOGRAM' | null,
    store: string | null,
    purchasedQuantity: string | null,
  ) => Promise<boolean>
  onToast: (toast: FichaToast) => void
  onClose: () => void
}

const EAN = /^(\d{8}|\d{13})$/
const FROM_OPENFOODFACTS = 'de Open Food Facts'
const FROM_LIST = 'de tu lista'
const FROM_NAME = 'del nombre'

const FIELD_LABEL: Record<CatalogueField, string> = {
  name: 'Nombre',
  brand: 'Marca',
  pack: 'Formato',
}

interface Undo {
  before: string | PackFormat
  source: PackSource | null
}

interface LatestPrice {
  amount: number
  pricePer: 'KILOGRAM' | null
  store: string | null
  purchasedAt: string | null
  quantity: string | null
  before: number | null
  pack: PackFormat | null
}

function latestPrice(
  entries: PriceEntry[],
  item: ListItem,
): LatestPrice | null {
  const priced = entries
    .filter((e): e is PriceEntry & { amount: number } => e.amount !== null)
    .sort((a, b) => {
      if (!a.purchased_at && !b.purchased_at) return 0
      if (!a.purchased_at) return 1
      if (!b.purchased_at) return -1
      return compareServerInstants(b.purchased_at, a.purchased_at)
    })
  const top = priced[0]
  if (top) {
    return {
      amount: top.amount,
      pricePer: top.price_per,
      store: top.store,
      purchasedAt: top.purchased_at ?? null,
      quantity: top.quantity ?? item.quantity,
      before: top.price_before ?? null,
      pack: top.pack ?? null,
    }
  }
  if (item.price != null) {
    return {
      amount: item.price,
      pricePer: item.price_per,
      store: item.price_store ?? item.stores[0] ?? null,
      purchasedAt: item.purchased_at,
      quantity: item.quantity,
      before: item.price_before ?? null,
      pack: item.pack ?? null,
    }
  }
  return null
}

const FROM_NAME_NOTE = 'Sacado del nombre del producto. Corrígelo si no es así.'

const BASIS_UNIT = { kg: 'kg', l: 'L', ud: 'ud', unit: 'ud' } as const

function LastPriceBlock({
  entries,
  item,
  displayStore,
}: {
  entries: PriceEntry[]
  item: ListItem
  displayStore: (raw: string) => string
}) {
  const latest = latestPrice(entries, item)
  if (!latest) return null

  const unitSuffix = latest.pricePer === 'KILOGRAM' ? '/kg' : '/ud'
  const pack = latest.pricePer === 'KILOGRAM' ? null : latest.pack
  const shelf = hasSize(pack)
    ? unitPrice(latest.amount, null, null, pack)
    : null
  const headline = shelf ? shelf.value : latest.amount
  const headlineSuffix = shelf ? `/${BASIS_UNIT[shelf.basis]}` : unitSuffix
  const sub = [
    shelf ? formatUnitPrice(latest.amount, latest.pricePer) : null,
    pack ? formatPack(pack) : null,
    latest.store ? displayStore(latest.store) : null,
    latest.purchasedAt ? formatChartDate(latest.purchasedAt) : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const curve = normalizeEntries(entries).entries

  return (
    <div className="ficha__last">
      <span className="ficha__last-figures">
        <span className="ficha__eyebrow">Último precio</span>
        <span className="ficha__last-amount">
          {formatAmount(headline)}
          <span className="ficha__last-unit">{headlineSuffix}</span>
        </span>
        {sub && <span className="ficha__last-sub">{sub}</span>}
        {latest.before != null && latest.before > latest.amount && (
          <span className="ficha__before">
            <Tag size={13} strokeWidth={2.2} aria-hidden />
            <span>
              Antes{' '}
              <span className="ficha__before-figure">
                {formatAmount(latest.before)}
                {unitSuffix}
              </span>{' '}
              · {savedPercent(latest.before, latest.amount)} % menos
            </span>
          </span>
        )}
      </span>
      <PriceBand
        records={curve}
        width={120}
        height={42}
        pad={6}
        strokeWidth={1.5}
        className="ficha__last-curve"
      />
    </div>
  )
}

function ProductField({
  glyph,
  compact,
  label,
  value,
  empty,
  mono,
  source,
  note,
  guess,
  onEdit,
  action,
  tip,
  undo,
}: {
  glyph: string
  compact?: boolean
  label: string
  value: string | null
  empty: string
  mono?: boolean
  source?: string
  note?: string
  guess?: boolean
  onEdit: () => void
  action?: ReactNode
  tip?: ReactNode
  undo?: { label: string; onUndo: () => void }
}) {
  const glyphClass = compact
    ? 'ficha__field-glyph ficha__field-glyph--compact'
    : 'ficha__field-glyph'
  const valueClass = [
    'ficha__field-value',
    value !== null && mono ? 'ficha__field-value--mono' : null,
    value === null ? 'ficha__field-value--empty' : null,
    value !== null && guess ? 'ficha__field-value--guess' : null,
  ]
    .filter(Boolean)
    .join(' ')
  const row = undo ? (
    <div className="ficha__field">
      <span className={glyphClass} aria-hidden="true">
        {glyph}
      </span>
      <span className="ficha__field-label">{label}</span>
      <span className="ficha__field-values">
        <button
          type="button"
          className={`ficha__field-hit ${valueClass}`}
          aria-label={`Cambiar ${label.toLowerCase()}: ${value ?? empty}`}
          onClick={onEdit}
        >
          {value ?? empty}
        </button>
        {source && <span className="ficha__field-source">{source} ·</span>}
        <button
          type="button"
          className="ficha__field-hit ficha__field-undo"
          aria-label={undo.label}
          onClick={undo.onUndo}
        >
          Deshacer
        </button>
        {note && <span className="ficha__field-note">{note}</span>}
      </span>
      {!action && (
        <button
          type="button"
          className="ficha__field-hit ficha__field-chevron"
          tabIndex={-1}
          aria-hidden="true"
          onClick={onEdit}
        >
          <ChevronRight size={14} />
        </button>
      )}
    </div>
  ) : (
    <button
      className="ficha__field ficha__field--tappable"
      aria-label={
        guess && value !== null
          ? `Cambiar ${label.toLowerCase()}. Sugerencia de la IA: ${value}`
          : undefined
      }
      onClick={onEdit}
    >
      <span className={glyphClass} aria-hidden="true">
        {glyph}
      </span>
      <span className="ficha__field-label">{label}</span>
      <span className="ficha__field-values">
        <span className={valueClass}>{value ?? empty}</span>
        {value !== null && source && (
          <span className="ficha__field-source">{source}</span>
        )}
        {value !== null && note && (
          <span className="ficha__field-note">{note}</span>
        )}
      </span>
      {!action && <ChevronRight size={14} className="ficha__field-chevron" />}
    </button>
  )
  if (!action) return row
  return (
    <div className="ficha__field-wrap">
      {row}
      {action}
      {tip}
    </div>
  )
}

function CategoryOptions({
  className,
  eyebrow,
  entries,
  suggested,
  onPick,
}: {
  className: string
  eyebrow?: string
  entries: CategoryRead[]
  suggested?: boolean
  onPick: (id: string) => void
}) {
  return (
    <div className={className}>
      {eyebrow && (
        <div className="ficha__eyebrow ficha__section-eyebrow">{eyebrow}</div>
      )}
      <ul aria-label={eyebrow ?? 'Categorías'}>
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              className="ficha__option"
              onClick={() => onPick(entry.id)}
            >
              {suggested && (
                <Sparkles
                  size={14}
                  strokeWidth={1.75}
                  role="img"
                  aria-label="Sugerencia de la IA"
                />
              )}
              {entry.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

interface Product {
  name: string
  brand: string | null
}

const productKey = (p: Product) =>
  `${foldText(p.name.trim())}\u0000${foldText((p.brand ?? '').trim())}`

function renameSuggestions(
  lines: ListItem[],
  self: ListItem,
  typed: string,
): Product[] {
  const needle = foldText(typed.trim())
  if (!needle) return []
  const seen = new Set([productKey(self)])
  const found: Product[] = []
  for (const line of lines) {
    const key = productKey(line)
    if (seen.has(key)) continue
    seen.add(key)
    if (foldText(line.name).includes(needle)) {
      found.push({ name: line.name, brand: line.brand })
    }
  }
  return found.slice(0, 5)
}

function withoutKey<T extends object>(obj: T, key: keyof T): T {
  const copy = { ...obj }
  delete copy[key]
  return copy
}

function showValue(value: string | PackFormat): string {
  return typeof value === 'string' ? value : formatPack(value)
}

const sameStores = (a: string[], b: string[]) =>
  a.length === b.length && a.every((s, i) => s === b[i])

function changes(item: ListItem, draft: ItemDraft): ItemDraft {
  const patch: ItemDraft = {}
  if (draft.name !== undefined && draft.name !== item.name) {
    patch.name = draft.name
  }
  if (draft.brand !== undefined && draft.brand !== item.brand) {
    patch.brand = draft.brand
  }
  if (draft.quantity !== undefined && draft.quantity !== item.quantity) {
    patch.quantity = draft.quantity
  }
  if (draft.stores && !sameStores(draft.stores, item.stores)) {
    patch.stores = draft.stores
  }
  const undoneOnly = draft.undo_pack_from_name && draft.pack === null
  if (
    draft.pack !== undefined &&
    !undoneOnly &&
    !samePack(draft.pack, item.pack ?? null)
  ) {
    patch.pack = draft.pack
    if (draft.pack_source) patch.pack_source = draft.pack_source
  }
  if (draft.ean !== undefined && draft.ean !== item.ean) {
    patch.ean = draft.ean
  }
  if (draft.undo_pack_from_name) patch.undo_pack_from_name = true
  if (
    draft.category !== undefined &&
    (draft.category !== item.category?.id || item.category_source !== 'typed')
  ) {
    patch.category = draft.category
  }
  return patch
}

type FilledPack = 'openfoodfacts' | 'copied' | null

function filledPack(before: ListItem, saved: ListItem): FilledPack {
  const source = saved.pack_source
  if (source !== 'openfoodfacts' && source !== 'copied') return null
  if (!saved.pack) return null
  if (before.pack && samePack(before.pack, saved.pack)) return null
  return source
}

function codeToast(
  known: boolean | null,
  brand: boolean,
  pack: FilledPack,
): FichaToast {
  const lead = 'Código guardado.'
  const copied = 'Formato copiado de otra línea de tu lista.'
  if (known === false) {
    return {
      lead,
      message:
        pack === 'copied'
          ? `Open Food Facts no lo conoce. ${copied}`
          : 'Open Food Facts no lo conoce, así que no hay más datos que añadir.',
    }
  }
  if (brand && pack === 'openfoodfacts') {
    return { lead, message: 'Marca y formato añadidos desde Open Food Facts.' }
  }
  if (brand && pack === 'copied') {
    return { lead, message: `Marca añadida desde Open Food Facts. ${copied}` }
  }
  if (brand) return { lead, message: 'Marca añadida desde Open Food Facts.' }
  if (pack === 'openfoodfacts') {
    return { lead, message: 'Formato añadido desde Open Food Facts.' }
  }
  if (pack === 'copied') return { lead, message: copied }
  return { lead, message: '' }
}

export function ItemFichaSheet({
  item,
  members,
  displayStore,
  getToken,
  listId,
  listItems,
  purchased,
  onSave,
  onSavePrice,
  onToast,
  onClose,
}: Props) {
  const sheetRef = useRef<SheetHandle>(null)
  const [subState, setSubState] = useState<SubState>('main')
  const [draft, setDraft] = useState<ItemDraft>({})
  const shown: ListItem = useMemo(() => {
    const line = { ...item, ...draft, category: item.category }
    if (!draft.brand || draft.brand === item.brand) return line
    return { ...line, stores: withOwnBrandStore(draft.brand, line.stores) }
  }, [item, draft])
  const shownRef = useRef(shown)
  useEffect(() => {
    shownRef.current = shown
  }, [shown])
  const patch = changes(item, draft)
  const dirty = Object.keys(patch).length > 0
  const [saving, setSaving] = useState(false)
  const [looking, setLooking] = useState(false)
  const lookupRef = useRef(0)
  const [scan, setScan] = useState<{
    ean: string
    known: boolean | null
    brand: string | null
    pack: { value: PackFormat; source: 'openfoodfacts' | 'copied' } | null
  } | null>(null)
  const [renameValue, setRenameValue] = useState(item.name)
  const renameInputRef = useRef<HTMLInputElement>(null)
  const [entries, setEntries] = useState<PriceEntry[]>([])
  const trimmed = renameValue.trim()
  const suggestions = useMemo(
    () =>
      subState === 'rename'
        ? renameSuggestions(listItems, shown, renameValue)
        : [],
    [subState, listItems, shown, renameValue],
  )
  const [draftPack, setDraftPack] = useState<PackFormat | null | undefined>(
    item.pack ?? null,
  )
  const [codeDraft, setCodeDraft] = useState('')
  const codeInputRef = useRef<HTMLInputElement>(null)
  const [scanning, setScanning] = useState(false)
  const [pendingCode, setPendingCode] = useState<{
    ean: string
    scanned: boolean
  } | null>(null)
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null)
  const [ignored, setIgnored] = useState<Set<CatalogueField>>(new Set())
  const [undo, setUndo] = useState<Partial<Record<CatalogueField, Undo>>>({})
  const [openTip, setOpenTip] = useState<CatalogueField | 'category' | null>(
    null,
  )
  const [droppedGuess, setDroppedGuess] = useState(false)
  const [categories, setCategories] = useState<CategoryRead[]>([])
  const [categoriesFailed, setCategoriesFailed] = useState(false)
  const [categoryQuery, setCategoryQuery] = useState('')
  const categoryInputRef = useRef<HTMLInputElement>(null)
  const [fresh, setFresh] = useState<Set<CatalogueField>>(new Set())
  const hasFormat = item.price_per !== 'KILOGRAM'
  const boughtQty =
    item.purchased && item.purchased_quantity != null
      ? item.purchased_quantity
      : item.quantity

  useEffect(() => {
    let cancelled = false
    getPriceHistory(getToken, listId, item.id)
      .then((data) => {
        if (!cancelled) setEntries(data.entries)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [getToken, listId, item.id])

  const fetchCategories = useCallback(
    (isCancelled: () => boolean = () => false) => {
      void loadCategories(getToken).then((all) => {
        if (isCancelled()) return
        setCategories(all)
        setCategoriesFailed(all.length === 0)
      })
    },
    [getToken],
  )

  useEffect(() => {
    let cancelled = false
    fetchCategories(() => cancelled)
    return () => {
      cancelled = true
    }
  }, [fetchCategories])

  useEffect(() => {
    if (!openTip) return
    function onClick(e: MouseEvent) {
      if (e.detail === 0) return
      const target = e.target as Element | null
      if (target?.closest('.ficha__tip, .ficha__badge--on')) return
      e.stopPropagation()
      e.preventDefault()
      setOpenTip(null)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [openTip])

  function go(next: SubState) {
    setSubState(next)
    setOpenTip(null)
    setFresh(new Set())
  }

  const differing = catalogue ? differingFields(shown, catalogue) : []

  function edit(change: ItemDraft) {
    setDraft((d) => ({ ...d, ...change }))
  }

  const packFromName =
    !draft.undo_pack_from_name && !!shown.pack && fromTheName(shown)

  function undoFromName() {
    if (!shown.name_as_entered) return
    edit({
      name: shown.name_as_entered,
      pack: null,
      pack_source: undefined,
      undo_pack_from_name: true,
    })
  }

  async function save() {
    if (!dirty || saving || looking) return
    setSaving(true)
    const saved = await onSave(patch)
    if (!saved) {
      setSaving(false)
      return
    }
    if (scan && patch.ean === scan.ean) {
      const brand = !!scan.brand && patch.brand === scan.brand
      const pack: FilledPack =
        patch.pack === undefined ||
        (scan.pack && patch.pack && samePack(patch.pack, scan.pack.value))
          ? filledPack(item, saved)
          : null
      onToast(codeToast(scan.known, brand, pack))
    }
    sheetRef.current?.close()
  }

  async function readCode(ean: string) {
    go('main')
    edit({ ean })
    const id = ++lookupRef.current
    let product: Awaited<ReturnType<typeof getBarcode>> | null = null
    let known: boolean | null = true
    setLooking(true)
    try {
      product = await getBarcode(getToken, ean, listId)
      if (product.name === null) known = false
    } catch (err) {
      known = err instanceof ApiError && err.status === 404 ? false : null
    } finally {
      if (id === lookupRef.current) setLooking(false)
    }
    if (id !== lookupRef.current) return
    const now = shownRef.current
    const brand = product?.brand && !now.brand ? product.brand : null
    const canFillPack =
      hasFormat &&
      (!hasSize(now.pack) ||
        now.pack_source === 'openfoodfacts' ||
        now.pack_source === 'copied')
    const offered =
      product?.list_pack != null
        ? { value: product.list_pack, source: 'copied' as const }
        : product?.pack != null
          ? { value: product.pack, source: 'openfoodfacts' as const }
          : null
    const ownContainer =
      !hasSize(now.pack) || !fromACode(now.pack_container_source)
        ? now.pack?.container
        : null
    const candidate =
      canFillPack && offered && (hasSize(offered.value) || !now.pack)
        ? {
            ...offered,
            value: ownContainer
              ? { ...offered.value, container: ownContainer }
              : offered.value,
          }
        : null
    const ownCode = ean === item.ean
    const restored =
      ownCode &&
      !!candidate &&
      !!item.pack &&
      samePack(item.pack, candidate.value)
    const filled = candidate && !restored ? candidate : null
    const next: ItemDraft = {}
    if (brand) next.brand = brand
    if (restored) {
      next.pack = item.pack
      if (item.pack_source) next.pack_source = item.pack_source
    }
    if (filled) {
      next.pack = filled.value
      next.pack_source = filled.source
    }
    if (Object.keys(next).length > 0) edit(next)
    setScan({ ean, known, brand, pack: filled })
    if (!product || product.name === null) {
      setCatalogue(null)
      setIgnored(new Set())
      setUndo({})
      setFresh(new Set())
      setOpenTip(null)
      return
    }
    const found: Catalogue = {
      ean,
      name: product.name,
      brand: product.brand,
      pack: product.pack,
    }
    const fields = differingFields(
      {
        ...now,
        brand: brand ?? now.brand,
        pack: filled ? filled.value : now.pack,
        pack_source: filled ? filled.source : now.pack_source,
      },
      found,
    )
    setCatalogue(found)
    setIgnored(new Set())
    setUndo({})
    setFresh(new Set(fields))
    setOpenTip(fields[0] ?? null)
  }

  function takeCode(ean: string, scanned: boolean) {
    if (shown.ean && shown.ean !== ean) {
      setPendingCode({ ean, scanned })
      go('confirm-code')
      return
    }
    void readCode(ean)
  }

  function current(field: CatalogueField): string | PackFormat | null {
    if (field === 'name') return shown.name
    if (field === 'brand') return shown.brand
    return shown.pack ?? null
  }

  function write(
    field: CatalogueField,
    value: string | PackFormat,
    source: PackSource,
  ) {
    if (field === 'name') edit({ name: value as string })
    else if (field === 'brand') edit({ brand: value as string })
    else if (catalogue) {
      edit({
        pack: value as PackFormat,
        pack_source: source,
        ean: catalogue.ean,
      })
    }
  }

  function takeSuggestion(field: CatalogueField) {
    const before = current(field)
    const value = catalogue?.[field]
    if (before === null || value == null) return
    setUndo((u) => ({
      ...u,
      [field]: { before, source: shown.pack_source ?? null },
    }))
    write(field, value, 'openfoodfacts')
    setOpenTip(null)
  }

  function restore(field: CatalogueField) {
    const was = undo[field]
    if (!was) return
    write(field, was.before, was.source ?? 'manual')
    setUndo((u) => withoutKey(u, field))
    setOpenTip(null)
  }

  function keepNew(field: CatalogueField) {
    setUndo((u) => withoutKey(u, field))
    setOpenTip(null)
  }

  function ignore(field: CatalogueField) {
    setIgnored((s) => new Set(s).add(field))
    setOpenTip(null)
  }

  function catalogueAction(field: CatalogueField) {
    const label = FIELD_LABEL[field]
    const was = undo[field]
    const value = catalogue?.[field]
    const showsUndo =
      !!was &&
      value != null &&
      current(field) !== null &&
      !differing.includes(field)
    const showsBulb =
      !showsUndo && differing.includes(field) && !ignored.has(field)
    if (!showsUndo && !showsBulb) return {}
    const open = openTip === field
    const toggle = () => setOpenTip(open ? null : field)
    const action = (
      <button
        type="button"
        className={[
          'ficha__badge',
          open ? 'ficha__badge--on' : null,
          showsBulb && fresh.has(field) ? 'ficha__badge--pulse' : null,
        ]
          .filter(Boolean)
          .join(' ')}
        aria-label={
          showsUndo
            ? `Deshacer ${label.toLowerCase()}`
            : `${label} en Open Food Facts`
        }
        aria-expanded={open}
        onClick={toggle}
      >
        <span>
          {showsUndo ? (
            <RotateCcw size={15} aria-hidden />
          ) : (
            <Lightbulb size={15} aria-hidden />
          )}
        </span>
      </button>
    )
    const tip = open && (
      <div
        className="ficha__tip"
        role="group"
        aria-label={
          showsUndo ? `${label} anterior` : `${label} en Open Food Facts`
        }
      >
        <span className="ficha__tip-arrow" aria-hidden />
        <span className="ficha__tip-text">
          {showsUndo && was ? (
            <>
              <span className="ficha__tip-src">Antes</span>
              <span className="ficha__tip-value">{showValue(was.before)}</span>
            </>
          ) : (
            <>
              <span className="ficha__tip-value">
                {value != null ? showValue(value) : ''}
              </span>
              <span className="ficha__tip-src">{FROM_OPENFOODFACTS}</span>
            </>
          )}
        </span>
        <span className="ficha__tip-actions">
          <button
            type="button"
            className="ficha__disc ficha__disc--no"
            aria-label={showsUndo ? 'Dejar el nuevo' : 'Ignorar'}
            onClick={() => (showsUndo ? keepNew(field) : ignore(field))}
          >
            <X size={15} strokeWidth={2.4} aria-hidden />
          </button>
          <button
            type="button"
            className="ficha__disc ficha__disc--yes"
            aria-label={showsUndo ? 'Restaurar' : 'Usar'}
            onClick={() => (showsUndo ? restore(field) : takeSuggestion(field))}
          >
            <Check size={15} strokeWidth={2.4} aria-hidden />
          </button>
        </span>
      </div>
    )
    return { action, tip }
  }

  const guess =
    item.category && item.category_source === 'ai' && !droppedGuess
      ? item.category
      : null
  const category: {
    current: CategoryRead | null
    guess: boolean
    source?: string
  } =
    draft.category !== undefined
      ? {
          current: {
            id: draft.category,
            name:
              draft.category === item.category?.id
                ? item.category.name
                : (categories.find((c) => c.id === draft.category)?.name ??
                  draft.category),
          },
          guess: false,
        }
      : guess
        ? { current: guess, guess: true }
        : item.category && item.category_source !== 'ai'
          ? {
              current: item.category,
              guess: false,
              source:
                item.category_source === 'openfoodfacts'
                  ? FROM_OPENFOODFACTS
                  : undefined,
            }
          : { current: null, guess: false }

  function pickCategory(id: string) {
    edit({ category: id })
    go('main')
  }

  function categoryAction() {
    if (!category.guess || !guess) return {}
    const open = openTip === 'category'
    const action = (
      <button
        type="button"
        className={['ficha__badge', open ? 'ficha__badge--on' : null]
          .filter(Boolean)
          .join(' ')}
        aria-label="Categoría sugerida por IA"
        aria-expanded={open}
        onClick={() => setOpenTip(open ? null : 'category')}
      >
        <span>
          <Sparkles size={15} aria-hidden />
        </span>
      </button>
    )
    const tip = open && (
      <div
        className="ficha__tip"
        role="group"
        aria-label="Categoría sugerida por IA"
      >
        <span className="ficha__tip-arrow" aria-hidden />
        <span className="ficha__tip-text">
          <span className="ficha__tip-value">Sugerido por IA</span>
        </span>
        <span className="ficha__tip-actions">
          <button
            type="button"
            className="ficha__disc ficha__disc--no"
            aria-label="Ignorar"
            onClick={() => {
              setDroppedGuess(true)
              setOpenTip(null)
            }}
          >
            <X size={15} strokeWidth={2.4} aria-hidden />
          </button>
          <button
            type="button"
            className="ficha__disc ficha__disc--yes"
            aria-label="Usar"
            onClick={() => {
              edit({ category: guess.id })
              setOpenTip(null)
            }}
          >
            <Check size={15} strokeWidth={2.4} aria-hidden />
          </button>
        </span>
      </div>
    )
    return { action, tip }
  }

  const categoryTop = category.current
    ? {
        label: category.guess ? 'Sugerida' : 'Actual',
        entry: category.current,
      }
    : null
  const categoryMatches = categoryQuery.trim()
    ? categories.filter((c) => matchesCategory(c.name, categoryQuery))
    : categories

  const label =
    subState === 'rename'
      ? 'Renombrar producto'
      : subState === 'brand'
        ? 'Marca'
        : subState === 'quantity'
          ? 'Cantidad'
          : subState === 'format'
            ? 'Formato'
            : subState === 'stores'
              ? 'Tiendas'
              : subState === 'code'
                ? 'Código de barras'
                : subState === 'confirm-code'
                  ? '¿Cambiar el código?'
                  : subState === 'price'
                    ? 'Registrar compra'
                    : subState === 'category'
                      ? 'Categoría'
                      : shown.name

  const storeNames = shown.stores.map(displayStore)
  const rastroSegments = buildRastroSegments(item, members, entries)
  const typedCode = codeDraft.replace(/\s/g, '')

  return (
    <Sheet
      ref={sheetRef}
      className="item-ficha-sheet"
      label={label}
      step={subState}
      onClose={onClose}
      guard={dirty}
      onDismiss={
        scanning
          ? () => setScanning(false)
          : subState === 'main'
            ? undefined
            : () => go('main')
      }
    >
      <div key={subState}>
        {subState === 'main' && (
          <div className="ficha">
            <div className="ficha__header">
              <div className="ficha__title">{shown.name}</div>
            </div>

            <LastPriceBlock
              entries={entries}
              item={shown}
              displayStore={displayStore}
            />

            {(entries.length > 0 || onSavePrice) && (
              <PriceHistoryBlock
                entries={entries}
                displayStore={displayStore}
                onLogPrice={onSavePrice ? () => go('price') : undefined}
              />
            )}

            <div className="ficha__section">
              <div className="ficha__eyebrow ficha__section-eyebrow">
                Producto
              </div>
              <ProductField
                glyph="Aa"
                compact
                label="Nombre"
                value={shown.name}
                empty="Sin nombre"
                onEdit={() => {
                  setRenameValue(shown.name)
                  go('rename')
                }}
                {...catalogueAction('name')}
              />
              <ProductField
                glyph={FIELD_SIGILS.brand}
                label="Marca"
                value={shown.brand}
                empty="Sin marca"
                onEdit={() => go('brand')}
                {...catalogueAction('brand')}
              />
              <ProductField
                glyph="≈"
                label="Categoría"
                value={category.current?.name ?? null}
                empty="Sin categoría"
                guess={category.guess}
                source={category.source}
                onEdit={() => {
                  setCategoryQuery('')
                  if (categoriesFailed) fetchCategories()
                  go('category')
                }}
                {...categoryAction()}
              />
              <ProductField
                glyph={FIELD_SIGILS.quantity}
                label="Cantidad"
                value={shown.quantity}
                empty="Sin cantidad"
                onEdit={() => go('quantity')}
              />
              {hasFormat && (
                <ProductField
                  glyph={FIELD_SIGILS.pack}
                  label="Formato"
                  value={shown.pack ? formatPack(shown.pack) : null}
                  empty="Sin formato"
                  mono
                  source={
                    shown.pack_source === 'openfoodfacts'
                      ? FROM_OPENFOODFACTS
                      : shown.pack_source === 'copied'
                        ? FROM_LIST
                        : packFromName
                          ? FROM_NAME
                          : undefined
                  }
                  undo={
                    packFromName && shown.name_as_entered
                      ? {
                          label: `Deshacer: devolver «${formatPack(shown.pack!)}» al nombre`,
                          onUndo: undoFromName,
                        }
                      : undefined
                  }
                  note={
                    shown.pack && !hasSize(shown.pack)
                      ? 'Sin tamaño: no se compara por litro'
                      : undefined
                  }
                  onEdit={() => {
                    setDraftPack(shown.pack ?? null)
                    go('format')
                  }}
                  {...catalogueAction('pack')}
                />
              )}
              <ProductField
                glyph={FIELD_SIGILS.stores}
                label="Tiendas"
                value={storeNames.length > 0 ? storeNames.join(', ') : null}
                empty="Sin tiendas"
                onEdit={() => go('stores')}
              />
              <ProductField
                glyph={FIELD_SIGILS.ean}
                label="Código"
                value={shown.ean}
                empty="Sin código"
                mono
                onEdit={() => {
                  setCodeDraft(shown.ean ?? '')
                  go('code')
                }}
                action={
                  <button
                    type="button"
                    className="ficha__icon-btn"
                    aria-label="Escanear el código de barras"
                    onClick={() => setScanning(true)}
                  >
                    <ScanBarcode size={18} aria-hidden />
                  </button>
                }
              />
            </div>

            {rastroSegments.length > 0 && (
              <div className="ficha__section">
                <div className="ficha__eyebrow ficha__section-eyebrow">
                  Rastro
                </div>
                <p className="ficha__rastro">
                  {rastroSegments.map((seg, i) =>
                    typeof seg === 'string' ? seg : <b key={i}>{seg.b}</b>,
                  )}
                </p>
              </div>
            )}

            {dirty && (
              <div className="ficha__footer">
                <button
                  className="ficha__save"
                  disabled={saving || looking}
                  onClick={() => void save()}
                >
                  <Check size={16} /> Guardar
                </button>
              </div>
            )}
          </div>
        )}

        {subState === 'rename' && (
          <div className="ficha ficha--sub">
            <div className="ficha__input-row">
              <ClearField
                label="nombre"
                hasValue={renameValue.length > 0}
                onClear={() => {
                  setRenameValue('')
                  renameInputRef.current?.focus()
                }}
              >
                <input
                  ref={renameInputRef}
                  className="ficha__input"
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && trimmed) {
                      edit({ name: trimmed })
                      go('main')
                    }
                  }}
                  autoFocus
                  aria-label="Nombre del producto"
                />
              </ClearField>
            </div>
            {purchased && (
              <p className="ficha__rename-note">
                Sus precios pasan al historial de precios del nuevo nombre.
              </p>
            )}
            {suggestions.length > 0 && (
              <ul
                className="ficha__suggestions"
                aria-label="Productos de la lista"
              >
                {suggestions.map((s) => (
                  <li key={productKey(s)}>
                    <button
                      className="ficha__suggestion"
                      onClick={() => {
                        edit({ name: s.name, brand: s.brand })
                        go('main')
                      }}
                    >
                      <span>{s.name}</span>
                      {s.brand && (
                        <span className="ficha__suggestion-brand">
                          {s.brand}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button
              className="ficha__done-btn"
              onClick={() => {
                edit({ name: trimmed })
                go('main')
              }}
              disabled={!trimmed}
              aria-label="Hecho"
            >
              Hecho
            </button>
          </div>
        )}

        {subState === 'category' && (
          <div className="ficha ficha--sub">
            <div className="ficha__header">
              <div className="ficha__title">{shown.name}</div>
              <div className="ficha__subtitle">Categoría</div>
            </div>
            <div className="ficha__input-row">
              <ClearField
                label="la búsqueda"
                hasValue={categoryQuery.length > 0}
                onClear={() => {
                  setCategoryQuery('')
                  categoryInputRef.current?.focus()
                }}
              >
                <input
                  ref={categoryInputRef}
                  className="ficha__input"
                  type="text"
                  value={categoryQuery}
                  onChange={(e) => setCategoryQuery(e.target.value)}
                  placeholder="Buscar categoría"
                  aria-label="Buscar categoría"
                />
              </ClearField>
            </div>
            {categoryQuery.trim() ? (
              categoriesFailed ? (
                <p className="ficha__options-none">
                  No se pudieron cargar las categorías.
                </p>
              ) : categoryMatches.length > 0 ? (
                <CategoryOptions
                  className="ficha__options ficha__options--found"
                  entries={categoryMatches}
                  onPick={pickCategory}
                />
              ) : (
                <p className="ficha__options-none">
                  Ninguna categoría coincide con «{categoryQuery.trim()}».
                  Prueba con una más general.
                </p>
              )
            ) : (
              <>
                {categoryTop && (
                  <CategoryOptions
                    className="ficha__options"
                    eyebrow={categoryTop.label}
                    entries={[categoryTop.entry]}
                    suggested={category.guess}
                    onPick={pickCategory}
                  />
                )}
                {categoriesFailed ? (
                  <p className="ficha__options-none">
                    No se pudieron cargar las categorías.
                  </p>
                ) : (
                  <CategoryOptions
                    className="ficha__options"
                    eyebrow="Todas"
                    entries={categories}
                    onPick={pickCategory}
                  />
                )}
              </>
            )}
          </div>
        )}

        {(subState === 'brand' || subState === 'quantity') && (
          <div className="ficha ficha--sub">
            <TagEditor
              item={shown}
              field={subState}
              items={listItems}
              onSave={(value) => {
                edit({ [subState]: value })
                go('main')
              }}
            />
          </div>
        )}

        {subState === 'stores' && (
          <div className="ficha ficha--sub">
            <StoreEditor
              item={shown}
              items={listItems}
              onSave={(stores) => {
                edit({ stores })
                go('main')
              }}
            />
          </div>
        )}

        {subState === 'format' && (
          <div className="ficha ficha--sub ficha--format">
            <PackFormatField
              initial={shown.pack ?? null}
              price={shown.price}
              units={parseQuantityFactor(boughtQty, null)}
              onChange={setDraftPack}
              containers={recentContainers(listItems)}
              hasEan={shown.ean != null}
              sourceNote={fromTheName(shown) ? FROM_NAME_NOTE : undefined}
            />
            <button
              className="ficha__done-btn"
              disabled={draftPack === undefined}
              onClick={() => {
                if (draftPack === undefined) return
                if (
                  draft.pack !== undefined &&
                  samePack(draftPack, item.pack ?? null)
                ) {
                  setDraft((d) => {
                    const next = { ...d }
                    delete next.pack
                    delete next.pack_source
                    if (next.ean === null) delete next.ean
                    return next
                  })
                } else if (!samePack(draftPack, shown.pack ?? null)) {
                  edit({ pack: draftPack, pack_source: 'manual', ean: null })
                }
                go('main')
              }}
            >
              Hecho
            </button>
          </div>
        )}

        {subState === 'code' && (
          <div className="ficha ficha--sub">
            <div className="ficha__header">
              <div className="ficha__title">{shown.name}</div>
              <div className="ficha__subtitle">Código de barras</div>
            </div>
            <div className="ficha__code">
              <label className="ficha__code-label" htmlFor="ficha-code">
                Código
              </label>
              <div className="ficha__input-row ficha__input-row--flush">
                <ClearField
                  label="código"
                  hasValue={codeDraft.length > 0}
                  onClear={() => {
                    setCodeDraft('')
                    codeInputRef.current?.focus()
                  }}
                >
                  <input
                    ref={codeInputRef}
                    id="ficha-code"
                    className="ficha__input ficha__input--mono"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={codeDraft}
                    onChange={(e) => setCodeDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && EAN.test(typedCode)) {
                        takeCode(typedCode, false)
                      }
                    }}
                    autoFocus
                  />
                </ClearField>
              </div>
              <p className="ficha__help">
                Las 8 o 13 cifras que hay bajo las barras. Al guardarlo, se
                rellena lo que falte, igual que al escanearlo.
              </p>
            </div>
            <button
              className="ficha__done-btn"
              disabled={!EAN.test(typedCode)}
              onClick={() => takeCode(typedCode, false)}
            >
              Hecho
            </button>
          </div>
        )}

        {subState === 'confirm-code' && pendingCode && (
          <div className="ficha ficha--sub">
            <div className="ficha__header ficha__header--plain">
              <div className="ficha__title">¿Cambiar el código?</div>
              <p className="ficha__lede">
                {shown.name} ya tiene otro código. Si has escaneado otro
                formato, quizá sea mejor añadirlo como otro producto.
              </p>
            </div>
            <div className="ficha__code">
              <dl className="ficha__compare">
                <dt>Tiene</dt>
                <dd className="ficha__compare-old">{shown.ean}</dd>
                <dt>{pendingCode.scanned ? 'Escaneado' : 'Escrito'}</dt>
                <dd className="ficha__compare-new">{pendingCode.ean}</dd>
              </dl>
              <p className="ficha__help">
                Lo que escribiste tú no cambia. Solo se rellenan los datos que
                falten.
              </p>
            </div>
            <div className="ficha__choice">
              <button
                className="ficha__choice-no"
                onClick={() => {
                  setPendingCode(null)
                  go('main')
                }}
              >
                Dejar el que tiene
              </button>
              <button
                className="ficha__choice-yes"
                onClick={() => {
                  const { ean } = pendingCode
                  setPendingCode(null)
                  void readCode(ean)
                }}
              >
                Cambiar el código
              </button>
            </div>
          </div>
        )}

        {subState === 'price' && onSavePrice && (
          <div className="ficha ficha--sub">
            <LogPurchaseForm
              item={shown}
              displayStore={displayStore}
              initialAmount={shown.price}
              initialStore={defaultPriceStore(item)}
              initialPurchasedQuantity={shown.purchased_quantity ?? null}
              onSave={(amount, pricePer, store, qty) => {
                void onSavePrice(amount, pricePer, store, qty).then((ok) => {
                  if (ok) go('main')
                })
              }}
            />
          </div>
        )}
      </div>

      {scanning && (
        <CameraScanner
          formats={['ean_8', 'ean_13']}
          hint="Apunta al código de barras del envase"
          caption={
            <span className="barcode-scanner__target">
              <span className="barcode-scanner__target-eyebrow">
                Código para
              </span>
              <span className="barcode-scanner__target-line">
                <span className="barcode-scanner__target-name">
                  {shown.name}
                </span>
              </span>
            </span>
          }
          onDetect={(ean) => {
            setScanning(false)
            takeCode(ean, true)
          }}
          onClose={() => setScanning(false)}
        />
      )}
    </Sheet>
  )
}
