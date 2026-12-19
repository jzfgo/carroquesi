import { Camera, Image } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useFeatureFlags } from '../contexts/FeatureFlagsContext'
import { useDeferredDelete } from '../hooks/useDeferredDelete'
import { filterItems } from '../hooks/useItemFilter'
import { useListItems } from '../hooks/useListItems'
import { useListSeen } from '../hooks/useListSeen'
import { useOnline } from '../hooks/useOnline'
import { useOwnBrandInference } from '../hooks/useOwnBrandInference'
import { usePWAInstall } from '../hooks/usePWAInstall'
import {
  ApiError,
  deleteList,
  getBarcode,
  getDueSuggestions,
  getElsewhereMatch,
  getList,
  getSuggestions,
  rebuyPurchaseItem,
  renameStore,
  setDefaultList,
  submitParsedReceipt,
  submitReceiptPrices,
  updateList,
} from '../lib/api'
import { recentContainers } from '../lib/containers'
import { isDismissed, writeDismissal } from '../lib/dismissedSuggestions'
import { FLAGS } from '../lib/featureFlags'
import { isTripOpen } from '../lib/isTripOpen'
import { computeCostSummary, tripDateInput } from '../lib/itemCost'
import { loadChains, withOwnBrandStore } from '../lib/ownBrands'
import { FIELD_SIGILS, parseInput } from '../lib/parseInput'
import { canReceivePush, enablePush, permissionState } from '../lib/push'
import { parseReceiptWithAi } from '../lib/receiptAi'
import { countPdfPages, uploadReceiptFile } from '../lib/receiptUpload'
import { isScanAlreadyLinked } from '../lib/scanAlreadyLinked'
import { hasSharingIntent } from '../lib/sharingIntent'
import { storeKey } from '../lib/storeKey'
import type {
  BarcodeRead,
  DueSuggestion,
  ElsewhereMatch,
  ListItem,
  NameMapping,
  NewPurchasedItem,
  ParsedInput,
  PricePatch,
  PurchaseSummary,
  ReceiptScanRequest,
  ReceiptScanResult,
  Suggestion,
} from '../types'
import { BarcodeScanner } from './BarcodeScanner'
import { CloseTripSheet } from './CloseTripSheet'
import { FilterBar } from './FilterBar'
import { ItemActionSheet } from './ItemActionSheet'
import { ItemFichaSheet } from './ItemFichaSheet'
import { ItemList } from './ItemList'
import { ListActionSheet } from './ListActionSheet'
import { ListHeader } from './ListHeader'
import './ListScreen.css'
import { NotificationPrimingCard } from './NotificationPrimingCard'
import {
  ReceiptConsentSheet,
  type ReceiptConsentSheetHandle,
} from './ReceiptConsentSheet'
import { ReceiptIllegibleSheet } from './ReceiptIllegibleSheet'
import ReceiptScanSheet, {
  type ReceiptConfirmMeta,
  type ReceiptScanTarget,
} from './ReceiptScanSheet'
import { SaveTicketSheet } from './SaveTicketSheet'
import { Sheet, type SheetHandle } from './Sheet'
import { SmartInputBar } from './SmartInputBar'
import { SmartSearchPill } from './SmartSearchPill'
import { Stack, type StackHandle } from './Stack'
import { Toast } from './Toast'

interface Props {
  listId: string
  listName: string
  listEmoji?: string | null
  listOwnerId: string
  isDefault?: boolean
  onRename?: (newName: string) => void
  onSetDefault?: (isDefault: boolean) => void
  onBack?: () => void
  onListGone?: (reason: 'not_found' | 'forbidden') => void
}

type EanLookupState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }

const keepPrevious = () => undefined

interface ToastState {
  message: string
  lead?: string
  strong?: string
  action?: { label: string; onClick: () => void }
}

export function ListScreen({
  listId,
  listName,
  listEmoji = null,
  listOwnerId,
  isDefault = false,
  onRename,
  onSetDefault,
  onBack,
  onListGone,
}: Props) {
  const { getToken, user, recordReceiptConsent } = useAuth()
  const [localListName, setLocalListName] = useState(listName)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: resets optimistic local title when polling confirms external rename
    setLocalListName(listName)
  }, [listName])
  const [localIsDefault, setLocalIsDefault] = useState(isDefault)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: syncs optimistic default flag when the route's list data refreshes
    setLocalIsDefault(isDefault)
  }, [isDefault])
  const [localEmoji, setLocalEmoji] = useState(listEmoji)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: resets optimistic emoji when the route's list data refreshes
    setLocalEmoji(listEmoji)
  }, [listEmoji])
  const { isEnabled } = useFeatureFlags()
  const { isIOS, isInstalled } = usePWAInstall()
  useListSeen(listId, getToken)
  useEffect(() => {
    void loadChains(getToken)
  }, [getToken])
  const isOffline = !useOnline()
  const [inputValue, setInputValue] = useState('')
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [toast, setToastState] = useState<ToastState | null>(null)
  const setToast = useCallback((msg: string | null) => {
    setToastState(msg === null ? null : { message: msg })
  }, [])
  const [pushPermission, setPushPermission] = useState(() => permissionState())
  const [menuOpen, setMenuOpen] = useState(false)
  const [filterQuery, setFilterQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [elsewhereMatch, setElsewhereMatch] = useState<ElsewhereMatch | null>(
    null,
  )
  const [stackHits, setStackHits] = useState<number | null>(null)
  const [activeItemId, setActiveItemId] = useState<string | null>(null)
  const [actionSheetTarget, setActionSheetTarget] = useState<{
    item: ListItem
    purchaseId?: string
  } | null>(null)
  const [scanning, setScanning] = useState(false)
  const [dueSuggestions, setDueSuggestions] = useState<DueSuggestion[]>([])

  const confirmListGone = useCallback(async (): Promise<boolean> => {
    if (!onListGone) return false
    try {
      await getList(getToken, listId)
      return false
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        onListGone('not_found')
        return true
      }
      if (err instanceof ApiError && err.status === 403) {
        onListGone('forbidden')
        return true
      }
      return false
    }
  }, [getToken, listId, onListGone])

  const handleRename = useCallback(
    async (listId: string, newName: string) => {
      if (isOffline) {
        setToast('No disponible sin conexión')
        return
      }
      const previous = localListName
      setLocalListName(newName)
      try {
        await updateList(getToken, listId, { name: newName })
        onRename?.(newName)
      } catch {
        setLocalListName(previous)
        setToast('No se pudo renombrar la lista')
      }
    },
    [getToken, isOffline, localListName, onRename, setToast],
  )

  const handleSetDefault = useCallback(async () => {
    if (isOffline) {
      setToast('No disponible sin conexión')
      return
    }
    setLocalIsDefault(true)
    try {
      await setDefaultList(getToken, listId)
      onSetDefault?.(true)
    } catch {
      setLocalIsDefault(false)
      setToast('No se pudo marcar como predeterminada')
    }
  }, [getToken, isOffline, listId, onSetDefault, setToast])

  const handleEmojiChange = useCallback(
    async (emoji: string | null) => {
      if (isOffline) {
        setToast('No disponible sin conexión')
        return
      }
      const previous = localEmoji
      setLocalEmoji(emoji)
      try {
        await updateList(getToken, listId, { emoji })
      } catch {
        setLocalEmoji(previous)
        setToast('No se pudo cambiar el emoji')
      }
    },
    [getToken, isOffline, listId, localEmoji, setToast],
  )

  const handleDelete = useCallback(
    async (listId: string) => {
      if (isOffline) {
        setToast('No disponible sin conexión')
        return
      }
      try {
        await deleteList(getToken, listId)
        setMenuOpen(false)
        onBack?.()
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setMenuOpen(false)
          onBack?.()
          return
        }
        if (err instanceof ApiError && err.status === 403) {
          if (await confirmListGone()) return
        }
        setToast('No se pudo eliminar la lista')
      }
    },
    [getToken, onBack, isOffline, confirmListGone, setToast],
  )

  const [eanLookup, setEanLookup] = useState<EanLookupState>({
    status: 'idle',
  })
  const eanRequestIdRef = useRef(0)
  const resetEanLookup = useCallback(() => {
    eanRequestIdRef.current++
    setEanLookup({ status: 'idle' })
  }, [])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const [receiptScanResult, setReceiptScanResult] =
    useState<ReceiptScanResult | null>(null)
  const [receiptScanTarget, setReceiptScanTarget] =
    useState<ReceiptScanTarget | null>(null)
  const [receiptImageUrl, setReceiptImageUrl] = useState<string | null>(null)
  const [receiptIsPdf, setReceiptIsPdf] = useState(false)
  const [receiptPdfPages, setReceiptPdfPages] = useState<number | null>(null)
  const [illegibleRescue, setIllegibleRescue] = useState<{
    store: string | null
    date: string | null
    total: number | null
    scanId: string | null
  } | null>(null)
  const receiptImageUrlRef = useRef<string | null>(null)
  const [receiptUploading, setReceiptUploading] = useState(false)
  const [receiptSourcePickerOpen, setReceiptSourcePickerOpen] = useState(false)
  const receiptSourceSheetRef = useRef<SheetHandle>(null)
  const receiptSourcePickedRef = useRef(false)
  const [consentSheetOpen, setConsentSheetOpen] = useState(false)
  const [consentBusy, setConsentBusy] = useState(false)
  const consentSheetRef = useRef<ReceiptConsentSheetHandle>(null)
  const scanAfterConsentRef = useRef(false)
  const currentUserId = user!.id

  const parsed = useMemo(() => parseInput(inputValue), [inputValue])
  const {
    visibleChip,
    storeToAdd,
    dismiss: dismissInferredStore,
  } = useOwnBrandInference(parsed.brand, parsed.stores)
  const {
    status,
    items,
    members,
    storeEntries,
    displayStore,
    applyStoreRename,
    togglePurchased,
    addItem,
    correctItem,
    removeItem,
    savePrice,
    retry,
  } = useListItems(listId, getToken, setToast, confirmListGone)

  const stackRef = useRef<StackHandle>(null)
  const invalidateAfterTripChange = useCallback(() => {
    retry()
    void stackRef.current?.refetch()
  }, [retry])

  const commitDelete = useCallback(
    async (item: ListItem) => {
      const write = removeItem(item.id)
      if (item.purchased) {
        await write.finally(() => stackRef.current?.refetch())
      } else {
        await write
      }
    },
    [removeItem],
  )
  const handleOfflineDelete = useCallback(() => {
    setToast('Sin conexión')
  }, [setToast])
  const [deleteAnnouncement, setDeleteAnnouncement] = useState('')
  const [pendingUndoFocusId, setPendingUndoFocusId] = useState<string | null>(
    null,
  )
  const {
    pendingIds: pendingDeleteIds,
    collapsingIds: collapsingDeleteIds,
    committingIds: committingDeleteIds,
    schedule: scheduleRawDelete,
    undo: undoRawDelete,
  } = useDeferredDelete({
    listId,
    onCommit: commitDelete,
    onOffline: handleOfflineDelete,
  })
  const scheduleDelete = useCallback(
    (item: ListItem): boolean => {
      const scheduled = scheduleRawDelete(item)
      if (scheduled) {
        setDeleteAnnouncement(`${item.name} eliminado`)
      }
      return scheduled
    },
    [scheduleRawDelete],
  )
  const undoDelete = useCallback(
    (itemId: string) => {
      undoRawDelete(itemId)
      setDeleteAnnouncement('')
      setPendingUndoFocusId((prev) => (prev === itemId ? null : prev))
    },
    [undoRawDelete],
  )
  const clearPendingUndoFocus = useCallback(() => {
    setPendingUndoFocusId(null)
  }, [])
  const focusUndoId = actionSheetTarget ? null : pendingUndoFocusId

  const handleRenameStore = useCallback(
    async (renamedKey: string, displayName: string) => {
      if (isOffline) {
        setToast('No disponible sin conexión')
        return
      }
      try {
        await renameStore(getToken, listId, renamedKey, displayName)
        applyStoreRename(renamedKey, displayName)
      } catch {
        setToast('No se pudo renombrar la tienda')
      }
    },
    [applyStoreRename, getToken, isOffline, listId, setToast],
  )

  useEffect(() => {
    const q = parsed.name.trim()
    const timer = setTimeout(
      () => {
        if (q.length < 2) {
          setSuggestions([])
          return
        }
        void getSuggestions(getToken, q).then(setSuggestions, keepPrevious)
      },
      q.length < 2 ? 0 : 300,
    )
    return () => clearTimeout(timer)
  }, [parsed.name, getToken])

  useEffect(() => {
    void getDueSuggestions(getToken, listId).then(
      setDueSuggestions,
      keepPrevious,
    )
  }, [listId, getToken])

  const handleReceiptScan = useCallback(
    (target?: ReceiptScanTarget) => {
      setReceiptScanTarget(target ?? null)
      if (user?.receiptConsent === 'granted') {
        setReceiptSourcePickerOpen(true)
      } else {
        setConsentSheetOpen(true)
      }
    },
    [user],
  )

  const handleConsentDecision = useCallback(
    (consent: 'granted' | 'declined') => {
      setConsentBusy(true)
      recordReceiptConsent(consent)
        .then(() => {
          scanAfterConsentRef.current = consent === 'granted'
          consentSheetRef.current?.close()
        })
        .catch(() => {
          setConsentBusy(false)
          setToast('No se pudo guardar tu preferencia. Inténtalo de nuevo.')
        })
    },
    [recordReceiptConsent, setToast],
  )

  const handleConsentClose = useCallback(() => {
    setConsentSheetOpen(false)
    setConsentBusy(false)
    if (scanAfterConsentRef.current) {
      scanAfterConsentRef.current = false
      setReceiptSourcePickerOpen(true)
    } else {
      setReceiptScanTarget(null)
    }
  }, [])

  const setReceiptImage = useCallback(
    (url: string | null, isPdf: boolean, pdfPages: number | null = null) => {
      if (receiptImageUrlRef.current) {
        URL.revokeObjectURL(receiptImageUrlRef.current)
      }
      receiptImageUrlRef.current = url
      setReceiptImageUrl(url)
      setReceiptIsPdf(isPdf)
      setReceiptPdfPages(pdfPages)
    },
    [],
  )

  useEffect(() => {
    return () => {
      if (receiptImageUrlRef.current) {
        URL.revokeObjectURL(receiptImageUrlRef.current)
      }
    }
  }, [])

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (!file) return
      if (file.size > 10 * 1024 * 1024) {
        setToast('El archivo es demasiado grande (máx. 10 MB)')
        return
      }
      setReceiptUploading(true)
      try {
        let parsed: ReceiptScanRequest
        try {
          parsed = await parseReceiptWithAi(file)
        } catch (e) {
          console.error('Receipt scan AI read failed:', e)
          setToast('No se pudo leer el ticket')
          setReceiptScanTarget(null)
          return
        }

        const isPdf = file.type === 'application/pdf'

        if (parsed.lines.length === 0) {
          let scanId: string | null = null
          let checkedDate: string | null = null
          try {
            const result = await submitParsedReceipt(getToken, listId, {
              ...parsed,
              purchase_id: receiptScanTarget?.purchaseId ?? null,
            })
            scanId = result.scan_id
            checkedDate = result.receipt_date ?? null
            void uploadReceiptFile(
              getToken,
              listId,
              result.scan_id,
              file,
            ).catch((e: unknown) => {
              console.error('Receipt file upload failed:', e)
            })
          } catch (e) {
            console.error('Illegible receipt store failed:', e)
          }
          if (receiptScanTarget) {
            if (scanId) {
              setToast(
                'No se pudo leer el ticket, pero la foto queda guardada en la compra',
              )
              invalidateAfterTripChange()
            } else {
              setToast('No se pudo leer el ticket')
            }
            setReceiptImage(null, isPdf)
            setReceiptScanTarget(null)
            return
          }
          setIllegibleRescue({
            store: parsed.store ?? null,
            date: checkedDate,
            total: parsed.receipt_total ?? null,
            scanId,
          })
          setReceiptImage(null, isPdf)
          return
        }

        const pdfPagesPromise = isPdf ? countPdfPages(file) : null
        const result = await submitParsedReceipt(getToken, listId, {
          ...parsed,
          purchase_id: receiptScanTarget?.purchaseId ?? null,
        })
        void uploadReceiptFile(getToken, listId, result.scan_id, file).catch(
          (e: unknown) => {
            console.error('Receipt file upload failed:', e)
          },
        )
        const pdfPages = pdfPagesPromise
          ? ((await pdfPagesPromise) ?? null)
          : null
        const inferred = result.target_purchase
        if (!receiptScanTarget && inferred) {
          setReceiptScanTarget({
            purchaseId: inferred.id,
            store: inferred.store ?? null,
            date: tripDateInput(inferred.opened_at),
            total: inferred.total ?? null,
          })
        }
        setReceiptScanResult(result)
        setReceiptImage(URL.createObjectURL(file), isPdf, pdfPages)
      } catch (e) {
        console.error('Receipt scan submit failed:', e)
        setToast('No se pudo procesar el ticket')
        setReceiptScanTarget(null)
      } finally {
        setReceiptUploading(false)
      }
    },
    [
      getToken,
      listId,
      setReceiptImage,
      receiptScanTarget,
      invalidateAfterTripChange,
      setToast,
    ],
  )

  const fetchResolveSuggestions = useCallback(
    (q: string) => getSuggestions(getToken, q),
    [getToken],
  )

  const handleReceiptConfirm = useCallback(
    async (
      patches: PricePatch[],
      mappings: NameMapping[],
      newItems: NewPurchasedItem[],
      meta: ReceiptConfirmMeta,
    ): Promise<boolean> => {
      if (!receiptScanResult) return false
      const endScan = () => {
        setReceiptScanResult(null)
        setReceiptScanTarget(null)
        setReceiptImage(null, false)
        invalidateAfterTripChange()
      }
      try {
        const data = await submitReceiptPrices(getToken, listId, {
          scan_id: receiptScanResult.scan_id,
          receipt_date: meta.receiptDate,
          store: meta.store,
          receipt_total: receiptScanResult.receipt_total,
          patches,
          new_items: newItems,
          mappings,
          purchase_id: receiptScanTarget?.purchaseId ?? null,
        })
        endScan()
        const n = data.items_updated
        const c = data.items_created
        const parts: string[] = []
        if (n > 0) {
          parts.push(
            `${n} precio${n !== 1 ? 's' : ''} actualizado${n !== 1 ? 's' : ''}`,
          )
        }
        if (c > 0) {
          parts.push(
            `${c} artículo${c !== 1 ? 's' : ''} añadido${c !== 1 ? 's' : ''}`,
          )
        }
        const s = data.items_skipped
        if (s > 0) {
          parts.push(`${s} línea${s !== 1 ? 's' : ''} ya en otro ticket`)
        }
        setToast(parts.length > 0 ? parts.join(' · ') : 'No se guardó nada')
        return true
      } catch (err) {
        if (isScanAlreadyLinked(err)) {
          endScan()
          setToast('El ticket ya estaba guardado')
          return true
        }
        setToast('No se pudieron guardar los precios')
        return false
      }
    },
    [
      getToken,
      listId,
      receiptScanResult,
      receiptScanTarget,
      invalidateAfterTripChange,
      setReceiptImage,
      setToast,
    ],
  )

  const handleTogglePurchased = useCallback(
    (itemId: string) => {
      void togglePurchased(itemId)
    },
    [togglePurchased],
  )

  const handleItemMenuOpen = useCallback((itemId: string) => {
    setActiveItemId(itemId)
  }, [])

  const handleOpenRowMenu = useCallback(
    (itemId: string) => {
      const target = items.find((i) => i.id === itemId)
      if (target) setActionSheetTarget({ item: target })
    },
    [items],
  )

  const handleOpenLineMenu = useCallback(
    (purchaseId: string, item: ListItem) => {
      setActionSheetTarget({ item, purchaseId })
    },
    [],
  )

  const handleDeleteById = useCallback(
    (itemId: string) => {
      const target = items.find((i) => i.id === itemId)
      if (target) scheduleDelete(target)
    },
    [items, scheduleDelete],
  )

  const handleCloneItem = useCallback(
    (itemId: string) => {
      const activeItem = items.find((i) => i.id === itemId)
      if (!activeItem) return
      void addItem({
        name: activeItem.name,
        brand: activeItem.brand,
        stores: activeItem.stores,
        quantity: activeItem.quantity,
        ean: activeItem.ean,
      })
    },
    [items, addItem],
  )

  const handleStackRebuy = useCallback(
    async (purchaseId: string, itemId: string) => {
      if (isOffline) {
        setToast('Sin conexión')
        return
      }
      try {
        await rebuyPurchaseItem(getToken, listId, purchaseId, itemId)
        invalidateAfterTripChange()
      } catch {
        setToast('No se pudo volver a comprar')
      }
    },
    [getToken, listId, isOffline, invalidateAfterTripChange, setToast],
  )

  const handleMenuToggle = useCallback(() => {
    setMenuOpen((prev) => !prev)
  }, [])

  const handleChange = useCallback(
    (value: string) => {
      resetEanLookup()
      setInputValue(value)
    },
    [resetEanLookup],
  )

  const handleSubmit = useCallback(() => {
    if (!parsed.name.trim()) return
    if (isOffline) {
      setToast('Sin conexión')
      return
    }
    const stores = storeToAdd
      ? [...new Set([...parsed.stores, storeToAdd])]
      : parsed.stores
    void addItem({ ...parsed, stores })
    resetEanLookup()
    setInputValue('')
  }, [parsed, addItem, storeToAdd, isOffline, setToast, resetEanLookup])

  const handleInputSuggestionAdd = useCallback(
    (suggestion: Suggestion) => {
      void addItem({
        name: suggestion.name,
        brand: suggestion.brand,
        stores: suggestion.stores,
        quantity: null,
      })
      setInputValue('')
      setSuggestions([])
    },
    [addItem],
  )

  const handleScanRequest = useCallback(() => {
    setScanning(true)
  }, [])

  const addScanned = useCallback(
    async (input: ParsedInput) => {
      const created = await addItem(input)
      if (!created) return
      setToastState({
        message: 'Añadido',
        strong: created.name,
        action: {
          label: 'Ajustar',
          onClick: () => {
            setToastState(null)
            setActiveItemId(created.id)
          },
        },
      })
    },
    [addItem],
  )

  const handleScanResult = useCallback(
    (product: BarcodeRead) => {
      setScanning(false)
      void addScanned({
        name: product.name ?? product.ean,
        brand: product.brand,
        stores: withOwnBrandStore(product.brand, []),
        quantity: null,
        ean: product.ean,
      })
    },
    [addScanned],
  )

  const handleScanNotFound = useCallback((ean: string) => {
    setScanning(false)
    setInputValue(`${FIELD_SIGILS.ean}${ean}`)
  }, [])

  const handleScanError = useCallback(
    (message: string) => {
      setScanning(false)
      setToast(message)
    },
    [setToast],
  )

  const handleReceiptSheetClose = useCallback(() => {
    setReceiptScanResult(null)
    setReceiptScanTarget(null)
    setReceiptImage(null, false)
  }, [setReceiptImage])

  const handleReReadReceipt = useCallback(() => {
    setReceiptSourcePickerOpen(true)
  }, [])

  const handleReceiptSourceClose = useCallback(() => {
    setReceiptSourcePickerOpen(false)
    if (!receiptSourcePickedRef.current) {
      setReceiptScanTarget(null)
    }
    receiptSourcePickedRef.current = false
  }, [])

  const handleSavePrice = useCallback(
    async (
      itemId: string,
      amount: number,
      pricePer: 'KILOGRAM' | null,
      store: string | null,
      purchasedQuantity: string | null,
    ) => {
      if (isOffline) {
        setToast('Sin conexión')
        return false
      }
      try {
        await savePrice(itemId, amount, pricePer, store, purchasedQuantity)
      } catch {
        setToast('No se pudo guardar el precio')
        return false
      }
      return true
    },
    [savePrice, isOffline, setToast],
  )

  const handleEanSearch = useCallback(
    async (ean: string) => {
      const requestId = ++eanRequestIdRef.current
      setEanLookup({ status: 'loading' })
      try {
        const product = await getBarcode(getToken, ean)
        if (requestId !== eanRequestIdRef.current) return
        setEanLookup({ status: 'idle' })
        setInputValue('')
        let stores = parsed.stores
        if (parsed.brand) {
          if (storeToAdd) stores = [...new Set([...stores, storeToAdd])]
        } else {
          stores = withOwnBrandStore(product.brand, stores)
        }
        void addScanned({
          name: product.name ?? product.ean,
          brand: parsed.brand ?? product.brand,
          stores,
          quantity: null,
          ean: product.ean,
        })
      } catch (err) {
        if (requestId !== eanRequestIdRef.current) return
        if (err instanceof ApiError && err.status === 404) {
          setEanLookup({ status: 'error', message: 'Código no encontrado' })
        } else {
          setEanLookup({ status: 'error', message: 'Error de conexión' })
        }
      }
    },
    [getToken, addScanned, parsed, storeToAdd],
  )

  const handleClear = useCallback(() => {
    resetEanLookup()
    setInputValue('')
  }, [resetEanLookup])

  const handleSuggestionAdd = useCallback(
    (s: DueSuggestion) => {
      void addItem({
        name: s.name,
        brand: s.brand,
        stores: s.stores,
        quantity: s.avg_quantity !== null ? String(s.avg_quantity) : null,
      })
      setDueSuggestions((prev) => prev.filter((x) => x.name !== s.name))
    },
    [addItem],
  )

  const handleSuggestionDismiss = useCallback((s: DueSuggestion) => {
    writeDismissal(s.name, s.dismissal_ttl_days)
    setDueSuggestions((prev) => prev.filter((x) => x.name !== s.name))
  }, [])

  const [closeTrip, setCloseTrip] = useState<{
    purchaseId?: string
    initialDate?: string
  } | null>(null)
  const handleCloseTrip = useCallback(
    (purchaseId?: string, initialDate?: string) => {
      setCloseTrip({ purchaseId, initialDate })
    },
    [],
  )
  const [saveTicketOpen, setSaveTicketOpen] = useState(false)
  const handleSaveTicket = useCallback(() => setSaveTicketOpen(true), [])
  const [correctingTrip, setCorrectingTrip] = useState<PurchaseSummary | null>(
    null,
  )

  const stores = useMemo(() => {
    const seen = new Set<string>()
    const result: string[] = []
    for (const item of items.filter((i) => !i.purchased)) {
      for (const s of item.stores) {
        const key = storeKey(s)
        if (!seen.has(key)) {
          seen.add(key)
          result.push(displayStore(s))
        }
      }
    }
    return result.sort()
  }, [items, displayStore])

  const filteredItems = useMemo(
    () => filterItems(items, filterQuery, { strictStore: searching }),
    [items, filterQuery, searching],
  )
  const allUnpurchasedCount = useMemo(
    () => items.filter((i) => !i.purchased).length,
    [items],
  )

  const filteredDueSuggestions = useMemo(
    () => dueSuggestions.filter((s) => !isDismissed(s.name)),
    [dueSuggestions],
  )

  useEffect(() => {
    const query = filterQuery.trim()
    if (!searching || query === '' || filteredItems.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear the stale answer on leaving the no-results state
      setElsewhereMatch(null)
      return
    }
    let cancelled = false
    const id = setTimeout(() => {
      void getElsewhereMatch(getToken, listId, query)
        .then((match) => {
          if (!cancelled) setElsewhereMatch(match)
        })
        .catch(() => {
          if (!cancelled) setElsewhereMatch(null)
        })
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [searching, filterQuery, filteredItems.length, getToken, listId])

  const pendingCost = useMemo(
    () => computeCostSummary(filteredItems.filter((item) => !item.purchased)),
    [filteredItems],
  )

  const openSearch = () => {
    setSearching(true)
    setFilterQuery('')
  }
  const closeSearch = () => {
    setSearching(false)
    setFilterQuery('')
  }
  const handleAddFromSearch = () => {
    const parsedSearch = parseInput(filterQuery)
    if (!parsedSearch.name.trim()) return
    if (isOffline) {
      setToast('Sin conexión')
      return
    }
    void addItem({
      ...parsedSearch,
      stores: withOwnBrandStore(parsedSearch.brand, parsedSearch.stores),
    })
    closeSearch()
  }

  return (
    <div
      className={
        searching ? 'list-screen list-screen--searching' : 'list-screen'
      }
    >
      <ListHeader
        title={localListName}
        emoji={localEmoji}
        onMenuOpen={handleMenuToggle}
        onBack={onBack}
        onSearch={items.length > 0 && !searching ? openSearch : undefined}
        searchSlot={
          searching ? (
            <SmartSearchPill
              query={filterQuery}
              onChange={setFilterQuery}
              onClose={closeSearch}
            />
          ) : undefined
        }
      />

      {isEnabled(FLAGS.PUSH_NOTIFICATIONS) && (
        <NotificationPrimingCard
          canReceive={canReceivePush({ isIOS, isInstalled })}
          permission={pushPermission}
          hasSharingIntent={members.size > 1 || hasSharingIntent(listId)}
          isIOS={isIOS}
          listName={localListName}
          onEnable={() =>
            void enablePush(getToken)
              .catch(() => setToast('No se pudieron activar los avisos'))
              .finally(() => setPushPermission(permissionState()))
          }
        />
      )}

      {items.length > 0 && (
        <FilterBar
          stores={stores}
          query={filterQuery}
          onChange={setFilterQuery}
          hidden={searching}
        />
      )}

      <ItemList
        status={status}
        items={filteredItems}
        totalItems={allUnpurchasedCount}
        searching={searching}
        query={filterQuery}
        elsewhereMatch={elsewhereMatch}
        onAddFromSearch={handleAddFromSearch}
        stackHits={stackHits}
        onTogglePurchased={handleTogglePurchased}
        onOpenActions={handleItemMenuOpen}
        onOpenMenu={handleOpenRowMenu}
        onDeleteItem={handleDeleteById}
        pendingDeleteIds={pendingDeleteIds}
        collapsingDeleteIds={collapsingDeleteIds}
        onUndoDelete={undoDelete}
        focusUndoId={focusUndoId}
        onUndoFocused={clearPendingUndoFocus}
        onRetry={retry}
        onClone={handleCloneItem}
        pendingCost={pendingCost}
        stack={
          <Stack
            ref={stackRef}
            listId={listId}
            getToken={getToken}
            onRebuy={handleStackRebuy}
            onOpenLine={handleItemMenuOpen}
            onOpenLineMenu={handleOpenLineMenu}
            onDeleteLine={scheduleDelete}
            pendingDeleteIds={pendingDeleteIds}
            collapsingDeleteIds={collapsingDeleteIds}
            committingDeleteIds={committingDeleteIds}
            onUndoDeleteLine={undoDelete}
            focusUndoId={focusUndoId}
            onUndoFocused={clearPendingUndoFocus}
            onCloseTrip={handleCloseTrip}
            onSaveTicket={handleSaveTicket}
            query={filterQuery}
            searching={searching}
            onSearchResults={setStackHits}
            receiptScan={
              isEnabled(FLAGS.AI_RECEIPT_SCANNING) &&
              user?.receiptConsent === 'granted'
            }
            onScanReceipt={handleReceiptScan}
            onReceiptError={() => setToast('No se pudo abrir el ticket')}
            onCorrect={setCorrectingTrip}
          />
        }
        displayStore={displayStore}
        onCloseTrip={handleCloseTrip}
        suggestions={filteredDueSuggestions}
        onSuggestionAdd={handleSuggestionAdd}
        onSuggestionDismiss={handleSuggestionDismiss}
      />

      {activeItemId &&
        (() => {
          const activeItem = items.find((i) => i.id === activeItemId)
          if (!activeItem) return null
          const isRecord =
            activeItem.purchased && !isTripOpen(activeItem.purchase_ends_at)
          const refreshLine = <T,>(write: Promise<T>): Promise<T> =>
            activeItem.purchased
              ? write.finally(() => void stackRef.current?.refetch())
              : write
          return (
            <ItemFichaSheet
              item={activeItem}
              members={members}
              displayStore={displayStore}
              getToken={getToken}
              listId={listId}
              listItems={items}
              purchased={activeItem.purchased}
              onSave={(patch) => refreshLine(correctItem(activeItemId, patch))}
              onSavePrice={
                isRecord
                  ? (amount, pricePer, store, qty) =>
                      handleSavePrice(
                        activeItemId,
                        amount,
                        pricePer,
                        store,
                        qty,
                      )
                  : undefined
              }
              onToast={(t) => setToastState(t)}
              onClose={() => setActiveItemId(null)}
            />
          )
        })()}

      {actionSheetTarget && (
        <ItemActionSheet
          item={actionSheetTarget.item}
          onRebuy={
            actionSheetTarget.item.purchased
              ? () => {
                  if (actionSheetTarget.purchaseId) {
                    void handleStackRebuy(
                      actionSheetTarget.purchaseId,
                      actionSheetTarget.item.id,
                    )
                  } else {
                    handleCloneItem(actionSheetTarget.item.id)
                  }
                }
              : undefined
          }
          onDelete={() => {
            if (scheduleDelete(actionSheetTarget.item)) {
              setPendingUndoFocusId(actionSheetTarget.item.id)
            }
          }}
          onClose={() => setActionSheetTarget(null)}
        />
      )}

      <span className="sr-only" role="status" aria-live="polite">
        {deleteAnnouncement}
      </span>

      {menuOpen && (
        <ListActionSheet
          listId={listId}
          listName={localListName}
          listEmoji={localEmoji}
          currentUserId={currentUserId}
          ownerId={listOwnerId}
          isDefault={localIsDefault}
          memberCount={members.size}
          onRename={(newName) => void handleRename(listId, newName)}
          onEmojiChange={(emoji) => void handleEmojiChange(emoji)}
          onDelete={() => void handleDelete(listId)}
          onSetDefault={() => void handleSetDefault()}
          onDefaultLocked={() =>
            setToast('Para cambiarla, marca otra lista como predeterminada')
          }
          onLeftList={() => onBack?.()}
          onListSuspect={() => void confirmListGone()}
          onReceiptScan={
            isEnabled(FLAGS.AI_RECEIPT_SCANNING)
              ? () => handleReceiptScan()
              : undefined
          }
          onClose={() => setMenuOpen(false)}
          storeEntries={storeEntries}
          onRenameStore={(key, name) => void handleRenameStore(key, name)}
        />
      )}
      {!menuOpen && !activeItemId && !actionSheetTarget && (
        <div className="bottom-panel">
          <SmartInputBar
            value={inputValue}
            parsed={parsed}
            items={items}
            suggestions={suggestions}
            onChange={handleChange}
            onSubmit={handleSubmit}
            onSuggestionAdd={handleInputSuggestionAdd}
            onClear={handleClear}
            onScanRequest={handleScanRequest}
            onEanSearch={handleEanSearch}
            eanLoading={eanLookup.status === 'loading'}
            eanError={eanLookup.status === 'error' ? eanLookup.message : null}
            inferredStoreChip={visibleChip}
            onDismissInferredStore={dismissInferredStore}
          />
        </div>
      )}
      {toast && (
        <Toast
          message={toast.message}
          strong={toast.strong}
          lead={toast.lead}
          action={toast.action}
          onDismiss={() => setToast(null)}
        />
      )}
      {scanning && (
        <BarcodeScanner
          getToken={getToken}
          onResult={handleScanResult}
          onNotFound={handleScanNotFound}
          onError={handleScanError}
          onClose={() => setScanning(false)}
        />
      )}

      {closeTrip && (
        <CloseTripSheet
          listId={listId}
          getToken={getToken}
          purchaseId={closeTrip.purchaseId}
          initialDate={closeTrip.initialDate}
          cartItems={
            closeTrip.purchaseId
              ? undefined
              : items.filter(
                  (i) => i.purchased && isTripOpen(i.purchase_ends_at),
                )
          }
          storeOptions={items.flatMap((i) => i.stores)}
          containers={recentContainers(items)}
          displayStore={displayStore}
          onClose={() => setCloseTrip(null)}
          showToast={setToast}
          onDone={() => {
            setCloseTrip(null)
            invalidateAfterTripChange()
          }}
          onScanReceipt={
            isEnabled(FLAGS.AI_RECEIPT_SCANNING)
              ? () => {
                  setCloseTrip(null)
                  handleReceiptScan()
                }
              : undefined
          }
        />
      )}

      {saveTicketOpen && (
        <SaveTicketSheet
          listId={listId}
          getToken={getToken}
          storeOptions={items.flatMap((i) => i.stores)}
          displayStore={displayStore}
          onClose={() => setSaveTicketOpen(false)}
          showToast={setToast}
          onDone={() => {
            setSaveTicketOpen(false)
            invalidateAfterTripChange()
          }}
          onScanReceipt={
            isEnabled(FLAGS.AI_RECEIPT_SCANNING)
              ? () => {
                  setSaveTicketOpen(false)
                  handleReceiptScan()
                }
              : undefined
          }
        />
      )}

      {correctingTrip && (
        <SaveTicketSheet
          key={correctingTrip.id}
          trip={correctingTrip}
          listId={listId}
          getToken={getToken}
          storeOptions={items.flatMap((i) => i.stores)}
          displayStore={displayStore}
          onClose={() => setCorrectingTrip(null)}
          showToast={setToast}
          onDone={() => {
            setCorrectingTrip(null)
            invalidateAfterTripChange()
          }}
        />
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,application/pdf"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      {consentSheetOpen && (
        <ReceiptConsentSheet
          ref={consentSheetRef}
          busy={consentBusy}
          onDecision={handleConsentDecision}
          onClose={handleConsentClose}
        />
      )}

      {receiptSourcePickerOpen && (
        <Sheet
          ref={receiptSourceSheetRef}
          label="Escanear ticket"
          className="receipt-source-picker"
          onClose={handleReceiptSourceClose}
        >
          <button
            className="receipt-source-picker__btn"
            onClick={() => {
              receiptSourcePickedRef.current = true
              cameraInputRef.current?.click()
              receiptSourceSheetRef.current?.close()
            }}
          >
            <Camera size={16} /> Tomar foto
          </button>
          <button
            className="receipt-source-picker__btn"
            onClick={() => {
              receiptSourcePickedRef.current = true
              fileInputRef.current?.click()
              receiptSourceSheetRef.current?.close()
            }}
          >
            <Image size={16} /> Elegir de galería
          </button>
        </Sheet>
      )}

      {receiptUploading && (
        <>
          <div className="sheet-overlay" />
          <div className="receipt-uploading-indicator">
            <span
              className="receipt-uploading-indicator__spinner"
              role="status"
              aria-label="Procesando ticket"
            />
            <span>Procesando ticket…</span>
          </div>
        </>
      )}

      {receiptScanResult && (
        <ReceiptScanSheet
          key={receiptScanResult.scan_id}
          result={receiptScanResult}
          candidateItems={items
            .filter((i) =>
              receiptScanTarget
                ? i.purchase_id === receiptScanTarget.purchaseId
                : !i.purchased ||
                  (isTripOpen(i.purchase_ends_at) && !i.purchase_has_receipt),
            )
            .map((i) => ({
              id: i.id,
              name: i.name,
              purchased: i.purchased,
              purchased_at: i.purchased_at,
              brand: i.brand,
              stores: i.stores,
              quantity: i.quantity,
              price: i.price,
              price_per: i.price_per,
              purchased_quantity: i.purchased_quantity,
              ean: i.ean,
              bought_by_weight: i.bought_by_weight,
              pack: i.pack ?? null,
            }))}
          getToken={getToken}
          showToast={setToast}
          store={receiptScanTarget?.store ?? receiptScanResult.store}
          target={receiptScanTarget}
          imageUrl={receiptImageUrl}
          isPdf={receiptIsPdf}
          pdfPages={receiptPdfPages}
          onConfirm={handleReceiptConfirm}
          onClose={handleReceiptSheetClose}
          onReReadReceipt={handleReReadReceipt}
          onFetchSuggestions={fetchResolveSuggestions}
          storeOptions={items.flatMap((i) => i.stores)}
          displayStore={displayStore}
        />
      )}

      {illegibleRescue && (
        <ReceiptIllegibleSheet
          listId={listId}
          getToken={getToken}
          scanId={illegibleRescue.scanId}
          rescuedStore={illegibleRescue.store}
          rescuedDate={illegibleRescue.date}
          rescuedTotal={illegibleRescue.total}
          storeOptions={items.flatMap((i) => i.stores)}
          displayStore={displayStore}
          showToast={setToast}
          onClose={() => {
            setIllegibleRescue(null)
            setReceiptImage(null, false)
          }}
          onDiscard={() => {
            setIllegibleRescue(null)
            setReceiptImage(null, false)
          }}
          onDone={(alreadySaved) => {
            setIllegibleRescue(null)
            setReceiptImage(null, false)
            invalidateAfterTripChange()
            setToast(
              alreadySaved ? 'El ticket ya estaba guardado' : 'Compra guardada',
            )
          }}
          onRetakePhoto={() => {
            setIllegibleRescue(null)
            handleReReadReceipt()
          }}
        />
      )}
    </div>
  )
}
