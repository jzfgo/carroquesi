import { Calendar, ChevronLeft, Receipt } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  ApiError,
  deletePurchase,
  manualPurchase,
  patchPurchase,
} from '../lib/api'
import { isOnline } from '../lib/connectivity'
import { formatAmount, formatFigure, parseAmount } from '../lib/formatPrice'
import { tripDateInput, tripDayLabel } from '../lib/itemCost'
import { storeKey } from '../lib/storeKey'
import type {
  PurchaseManualBody,
  PurchasePatchBody,
  PurchaseSummary,
} from '../types'
import './SaveTicketSheet.css'
import { Sheet } from './Sheet'
import { StoreSelect } from './StoreSelect'

interface Props {
  listId: string
  getToken: () => Promise<string>
  storeOptions?: string[]
  displayStore: (raw: string) => string
  onClose: () => void
  onDone: () => void
  onDeleted?: () => void
  onListSuspect?: () => void
  showToast: (msg: string) => void
  onScanReceipt?: () => void
  trip?: PurchaseSummary
}

const DELETE_TITLE = '¿Eliminar esta compra?'

const lineCountLabel = (count: number) =>
  count === 0
    ? 'sin productos'
    : `${count} ${count === 1 ? 'producto' : 'productos'}`

const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`
}

export function SaveTicketSheet({
  listId,
  getToken,
  storeOptions = [],
  displayStore,
  onClose,
  onDone,
  onDeleted,
  onListSuspect,
  showToast,
  onScanReceipt,
  trip,
}: Props) {
  const [store, setStore] = useState(
    trip?.store ? displayStore(trip.store) : '',
  )
  const [extraStores, setExtraStores] = useState<string[]>(
    trip?.store ? [trip.store] : [],
  )
  const [storeSubsheet, setStoreSubsheet] = useState(false)
  const [newStoreText, setNewStoreText] = useState('')
  const [date, setDate] = useState(
    trip ? tripDateInput(trip.opened_at) : today(),
  )
  const [startDate] = useState(date)
  const [totalText, setTotalText] = useState(
    trip?.total != null ? formatFigure(trip.total) : '',
  )
  const [startTotal] = useState(() => parseAmount(totalText))
  const [saving, setSaving] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [keptPurchase, setKeptPurchase] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const { stores, rawByShown } = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    const raws = new Map<string, string>()
    for (const raw of [...storeOptions, ...extraStores]) {
      if (!raw) continue
      const key = storeKey(raw)
      if (!seen.has(key)) {
        seen.add(key)
        const shown = displayStore(raw)
        out.push(shown)
        if (!raws.has(shown)) raws.set(shown, raw)
      }
    }
    return { stores: out, rawByShown: raws }
  }, [storeOptions, extraStores, displayStore])
  const storeToSend = (rawByShown.get(store) ?? store).trim() || null

  const storeChanged =
    trip != null &&
    storeKey(store) !== storeKey(trip.store ? displayStore(trip.store) : '')
  const dateChanged = trip != null && date !== startDate
  const totalChanged = trip != null && parseAmount(totalText) !== startTotal
  const changed = storeChanged || dateChanged || totalChanged
  const totalMissing =
    trip != null && trip.total != null && parseAmount(totalText) == null
  const title = trip ? 'Corregir la compra' : 'Guardar un ticket'

  const confirmNewStore = () => {
    const v = newStoreText.trim()
    if (!v) return
    setExtraStores((xs) =>
      xs.some((x) => storeKey(x) === storeKey(v)) ? xs : [...xs, v],
    )
    setStore(v)
    setStoreSubsheet(false)
  }

  const save = async () => {
    if (!isOnline()) {
      showToast('Sin conexión')
      return
    }
    setSaving(true)
    if (trip) {
      try {
        const body: PurchasePatchBody = {}
        if (storeChanged) body.store = storeToSend
        if (dateChanged) body.date = date
        if (totalChanged) body.total = parseAmount(totalText)
        await patchPurchase(getToken, listId, trip.id, body)
        onDone()
      } catch {
        showToast('No se pudo guardar el cambio')
      } finally {
        setSaving(false)
      }
      return
    }
    try {
      const body: PurchaseManualBody = {
        date,
        store: storeToSend,
        total: parseAmount(totalText),
      }
      await manualPurchase(getToken, listId, body)
      onDone()
    } catch {
      showToast('No se pudo guardar la compra')
    } finally {
      setSaving(false)
    }
  }

  const keepPurchase = () => {
    if (deleting) return
    setConfirmingDelete(false)
    setKeptPurchase(true)
  }

  const removePurchase = async () => {
    if (!trip) return
    if (!isOnline()) {
      showToast('Sin conexión')
      return
    }
    setDeleting(true)
    try {
      await deletePurchase(getToken, listId, trip.id)
    } catch (error) {
      const status = error instanceof ApiError ? error.status : null
      if (status !== 404) {
        showToast('No se pudo eliminar la compra')
        if (status === 403) onListSuspect?.()
        setDeleting(false)
        return
      }
    }
    onDeleted?.()
  }

  const step = storeSubsheet
    ? 'store'
    : confirmingDelete
      ? 'confirm-delete'
      : 'form'
  const labels = {
    store: 'Nueva tienda',
    'confirm-delete': DELETE_TITLE,
    form: title,
  }
  const dismissals = {
    store: () => setStoreSubsheet(false),
    'confirm-delete': keepPurchase,
    form: undefined,
  }
  return (
    <Sheet
      className={`save-sheet${step === 'store' ? ' save-sheet--editing' : ''}`}
      step={step}
      onClose={onClose}
      guard={
        trip
          ? changed
          : store !== '' ||
            extraStores.length > 0 ||
            totalText !== '' ||
            date !== startDate
      }
      onDismiss={dismissals[step]}
      label={labels[step]}
    >
      {step === 'store' ? (
        <div key="store" className="modal-sheet__view">
          <button
            type="button"
            className="save-sheet__back"
            onClick={() => setStoreSubsheet(false)}
          >
            <ChevronLeft size={22} strokeWidth={1.8} aria-hidden />
            {title}
          </button>
          <div className="save-sheet__body modal-sheet__body">
            <label className="save-field">
              <span className="save-field__label">Tienda</span>
              <input
                className="save-field__box"
                value={newStoreText}
                onChange={(e) => setNewStoreText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') confirmNewStore()
                }}
                placeholder="Nombre de la tienda"
                autoFocus
              />
            </label>
          </div>
          <div className="save-sheet__footer modal-sheet__foot">
            <button
              type="button"
              className="save-sheet__save"
              onClick={confirmNewStore}
              disabled={newStoreText.trim() === ''}
            >
              Usar esta tienda
            </button>
          </div>
        </div>
      ) : step === 'confirm-delete' && trip ? (
        <div
          key="confirm-delete"
          className="modal-sheet__view"
          role="group"
          aria-labelledby="delete-purchase-title"
          aria-describedby="delete-purchase-details"
        >
          <div className="save-sheet__confirm modal-sheet__body">
            <h2 id="delete-purchase-title" className="save-sheet__title">
              {DELETE_TITLE}
            </h2>
            <div id="delete-purchase-details">
              <p className="save-sheet__confirm-store">
                {trip.store ? displayStore(trip.store) : 'Sin tienda'}
              </p>
              <p className="save-sheet__confirm-meta">
                {[
                  tripDayLabel(trip.opened_at),
                  lineCountLabel(trip.line_count),
                  ...(trip.total != null ? [formatAmount(trip.total)] : []),
                ].join(' · ')}
              </p>
              <p className="save-sheet__confirm-warning">
                {trip.line_count > 0 &&
                  'Se borrarán también sus productos y sus precios. '}
                Esta acción no se puede deshacer.
              </p>
            </div>
          </div>
          <div className="save-sheet__confirm-actions modal-sheet__foot">
            <button
              type="button"
              className="save-sheet__cancel"
              onClick={keepPurchase}
              aria-disabled={deleting || undefined}
              autoFocus
            >
              Cancelar
            </button>
            <button
              type="button"
              className="save-sheet__confirm-delete"
              onClick={removePurchase}
              disabled={deleting}
            >
              {deleting ? 'Eliminando…' : 'Eliminar'}
            </button>
          </div>
        </div>
      ) : (
        <div key="form" className="modal-sheet__view">
          <div className="modal-sheet__body">
            <div className="save-sheet__head">
              <h2 className="save-sheet__title">{title}</h2>
              <p className="save-sheet__subtitle">
                {trip
                  ? 'Cambia la tienda, la fecha o el total'
                  : 'De una compra que no apuntaste aquí'}
              </p>
            </div>

            {onScanReceipt && !trip && (
              <button
                type="button"
                className="save-sheet__scan"
                onClick={onScanReceipt}
              >
                <Receipt size={16} aria-hidden /> Escanear el ticket
              </button>
            )}

            <div className="save-sheet__field-block">
              <span className="save-field__label">Tienda · opcional</span>
              <StoreSelect
                className="save-sheet__store"
                options={stores}
                value={store}
                onSelect={setStore}
                onAddNew={() => {
                  setNewStoreText('')
                  setKeptPurchase(false)
                  setStoreSubsheet(true)
                }}
                emptyLabel="Sin tienda"
              />
            </div>

            <div className="save-sheet__row">
              <label className="save-sheet__field-block">
                <span className="save-field__label">Fecha</span>
                <span className="save-date">
                  <Calendar size={14} aria-hidden />
                  <input
                    type="date"
                    className="save-date__input"
                    value={date}
                    max={today()}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </span>
              </label>
              <label className="save-sheet__field-block">
                <span className="save-field__label">
                  {trip?.total != null ? 'Total' : 'Total · opcional'}
                </span>
                <span className="save-total">
                  <input
                    className="save-total__input"
                    value={totalText}
                    onChange={(e) => setTotalText(e.target.value)}
                    placeholder="0,00"
                    inputMode="decimal"
                  />
                  <span className="save-total__euro">€</span>
                </span>
              </label>
            </div>
          </div>
          <div className="save-sheet__footer modal-sheet__foot">
            <button
              type="button"
              className="save-sheet__save"
              onClick={save}
              disabled={saving || (trip != null && (!changed || totalMissing))}
            >
              {saving
                ? 'Guardando…'
                : trip
                  ? 'Guardar cambios'
                  : 'Guardar compra'}
            </button>
            {trip && onDeleted && (
              <button
                type="button"
                className="save-sheet__delete"
                onClick={() => setConfirmingDelete(true)}
                disabled={saving}
                autoFocus={keptPurchase}
              >
                Eliminar compra
              </button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  )
}
