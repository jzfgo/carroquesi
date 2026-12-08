import { Calendar, ChevronLeft, Receipt } from 'lucide-react'
import { useMemo, useState } from 'react'
import { manualPurchase } from '../lib/api'
import { isOnline } from '../lib/connectivity'
import { parseAmount } from '../lib/formatPrice'
import { storeKey } from '../lib/storeKey'
import type { PurchaseManualBody } from '../types'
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
  showToast: (msg: string) => void
  onScanReceipt?: () => void
}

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
  showToast,
  onScanReceipt,
}: Props) {
  const [store, setStore] = useState('')
  const [extraStores, setExtraStores] = useState<string[]>([])
  const [storeSubsheet, setStoreSubsheet] = useState(false)
  const [newStoreText, setNewStoreText] = useState('')
  const [date, setDate] = useState(today())
  const [startDate] = useState(date)
  const [totalText, setTotalText] = useState('')
  const [saving, setSaving] = useState(false)

  const stores = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const raw of [...storeOptions, ...extraStores]) {
      if (!raw) continue
      const key = storeKey(raw)
      if (!seen.has(key)) {
        seen.add(key)
        out.push(displayStore(raw))
      }
    }
    return out
  }, [storeOptions, extraStores, displayStore])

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
    try {
      const body: PurchaseManualBody = {
        date,
        store: store.trim() || null,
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

  const step: 'store' | 'form' = storeSubsheet ? 'store' : 'form'
  return (
    <Sheet
      className={`save-sheet${step !== 'form' ? ' save-sheet--editing' : ''}`}
      step={step}
      onClose={onClose}
      guard={
        store !== '' ||
        extraStores.length > 0 ||
        totalText !== '' ||
        date !== startDate
      }
      onDismiss={step === 'store' ? () => setStoreSubsheet(false) : undefined}
      label={step === 'store' ? 'Nueva tienda' : 'Guardar un ticket'}
    >
      {step === 'store' ? (
        <div>
          <button
            type="button"
            className="save-sheet__back"
            onClick={() => setStoreSubsheet(false)}
          >
            <ChevronLeft size={22} strokeWidth={1.8} aria-hidden />
            Guardar un ticket
          </button>
          <div className="save-sheet__body">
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
          <div className="save-sheet__footer">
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
      ) : (
        <div>
          <div className="save-sheet__head">
            <h2 className="save-sheet__title">Guardar un ticket</h2>
            <p className="save-sheet__subtitle">
              De una compra que no apuntaste aquí
            </p>
          </div>

          {onScanReceipt && (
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
              <span className="save-field__label">Total · opcional</span>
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

          <div className="save-sheet__footer">
            <button
              type="button"
              className="save-sheet__save"
              onClick={save}
              disabled={saving}
            >
              {saving ? 'Guardando…' : 'Guardar compra'}
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
