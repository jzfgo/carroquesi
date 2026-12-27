import { Activity, useMemo, useRef, useState } from 'react'
import { usePriceHistory } from '../hooks/usePriceHistory'
import {
  draftChanges,
  type FichaStep,
  type ItemDraft,
  shownLine,
} from '../lib/itemDraft'
import type { ListItem, Member } from '../types'
import { type FichaToast, ItemFicha } from './ItemFicha'
import { PriceHistoryView } from './PriceHistoryView'
import { Sheet, type SheetHandle } from './Sheet'

interface Props {
  item: ListItem
  members: Map<string, Member>
  displayStore: (raw: string) => string
  getToken: () => Promise<string>
  listId: string
  listItems: ListItem[]
  onSave: (itemId: string, patch: ItemDraft) => Promise<ListItem | null>
  onToast: (toast: FichaToast) => void
  onClose: () => void
}

interface Visit {
  key: number
  itemId: string
  draft: ItemDraft
}

interface Place {
  step: FichaStep
  scanning: boolean
  inHistory: boolean
  visit: Visit | null
}

const STEP_LABEL: Record<Exclude<FichaStep, 'main'>, string> = {
  rename: 'Renombrar producto',
  brand: 'Marca',
  quantity: 'Cantidad',
  format: 'Formato',
  stores: 'Tiendas',
  code: 'Código de barras',
  'confirm-code': '¿Cambiar el código?',
  price: 'Precio',
  category: 'Categoría',
}

const isDirty = (item: ListItem, draft: ItemDraft) =>
  Object.keys(draftChanges(item, draft)).length > 0

export function ItemFichaSheet({
  item,
  members,
  displayStore,
  getToken,
  listId,
  listItems,
  onSave,
  onToast,
  onClose,
}: Props) {
  const sheetRef = useRef<SheetHandle>(null)
  const visitsRef = useRef(0)
  const [draft, setDraft] = useState<ItemDraft>({})
  const [place, setPlace] = useState<Place>({
    step: 'main',
    scanning: false,
    inHistory: false,
    visit: null,
  })
  const { visit, inHistory } = place
  const openable = useMemo(
    () => new Set([item.id, ...listItems.map((line) => line.id)]),
    [item.id, listItems],
  )
  const revisitsOwn = visit?.itemId === item.id
  const visited = revisitsOwn
    ? item
    : (listItems.find((line) => line.id === visit?.itemId) ?? null)
  if (visit && !visited) {
    setPlace({ ...place, visit: null, step: 'main', scanning: false })
  }
  const visitedDraft = revisitsOwn ? draft : (visit?.draft ?? {})
  const showsHistory = inHistory && !visited
  const showsOwn = !inHistory || revisitsOwn
  const step = showsHistory ? 'main' : place.step
  const scanning = !showsHistory && place.scanning
  const own = usePriceHistory(getToken, listId, item.id)
  const other = usePriceHistory(
    getToken,
    listId,
    visited && !revisitsOwn ? visited.id : null,
  )

  const setStep = (next: FichaStep) => setPlace((p) => ({ ...p, step: next }))
  const setScanning = (next: boolean) =>
    setPlace((p) => ({ ...p, scanning: next }))

  function leave(key: number | undefined) {
    setPlace((p) =>
      p.visit?.key === key
        ? { ...p, visit: null, step: 'main', scanning: false }
        : p,
    )
  }

  function openPurchase(itemId: string) {
    const key = ++visitsRef.current
    setPlace((p) => ({
      ...p,
      step: 'main',
      scanning: false,
      visit: { key, itemId, draft: {} },
    }))
  }

  function editVisit(key: number, update: (draft: ItemDraft) => ItemDraft) {
    setPlace((p) =>
      p.visit?.key === key
        ? { ...p, visit: { ...p.visit, draft: update(p.visit.draft) } }
        : p,
    )
  }

  async function finishSave(toast: FichaToast | null) {
    if (!visit) {
      if (toast) onToast(toast)
      sheetRef.current?.close()
      return
    }
    if (revisitsOwn) setDraft({})
    const history = await own.reload()
    leave(visit.key)
    const notice = !history
      ? toast
        ? 'No se pudo actualizar el historial'
        : 'Guardado, pero no se pudo actualizar el historial'
      : history.entries.some((e) => e.item_id === visit.itemId)
        ? null
        : `Ya no está en ${history.category?.name ?? item.name}`
    if (toast && notice) {
      onToast({ ...toast, message: `${toast.message} ${notice}.`.trim() })
    } else if (toast) onToast(toast)
    else if (notice) onToast({ message: notice })
  }

  function dismissal(): (() => void) | undefined {
    if (scanning) return () => setScanning(false)
    if (step !== 'main') return () => setStep('main')
    if (visited) return () => leave(visit?.key)
    if (inHistory) {
      return () =>
        setPlace((p) => ({ ...p, inHistory: false, visit: null, step: 'main' }))
    }
    return undefined
  }

  const shownItem = visited ?? item
  const shownDraft = visited ? visitedDraft : draft
  const label = showsHistory
    ? 'Historial de precios'
    : step === 'main'
      ? shownLine(shownItem, shownDraft).name
      : STEP_LABEL[step]

  const shared = {
    members,
    displayStore,
    getToken,
    listId,
    listItems,
    onStep: setStep,
    onScanning: setScanning,
    onSaved: finishSave,
  }

  return (
    <Sheet
      ref={sheetRef}
      className="item-ficha-sheet"
      label={label}
      step={showsHistory ? 'history' : `${visited ? visit?.key : ''}:${step}`}
      onClose={onClose}
      guard={isDirty(item, draft)}
      stepGuard={
        !!visited &&
        !revisitsOwn &&
        step === 'main' &&
        !scanning &&
        isDirty(visited, visitedDraft)
      }
      onDismiss={dismissal()}
    >
      <ItemFicha
        {...shared}
        item={item}
        draft={draft}
        step={showsOwn ? step : null}
        scanning={showsOwn && scanning}
        history={own.history}
        onDraft={setDraft}
        onOpenHistory={
          inHistory
            ? undefined
            : () => setPlace((p) => ({ ...p, inHistory: true }))
        }
        onSave={(patch) => onSave(item.id, patch)}
      />

      {inHistory && own.history && (
        <Activity mode={showsHistory ? 'visible' : 'hidden'}>
          <div className="modal-sheet__view">
            <div className="ficha ficha--sub modal-sheet__body">
              <PriceHistoryView
                history={own.history}
                productName={item.name}
                displayStore={displayStore}
                openable={openable}
                onOpenPurchase={openPurchase}
              />
            </div>
          </div>
        </Activity>
      )}

      {visit && visited && !revisitsOwn && (
        <ItemFicha
          key={visit.key}
          {...shared}
          item={visited}
          draft={visit.draft}
          step={step}
          scanning={scanning}
          history={other.history}
          onDraft={(update) => editVisit(visit.key, update)}
          onSave={(patch) => onSave(visited.id, patch)}
        />
      )}
    </Sheet>
  )
}
