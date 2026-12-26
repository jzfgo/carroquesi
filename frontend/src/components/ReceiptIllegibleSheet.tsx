import {
  ChevronDown,
  ImageOff,
  Pencil,
  ScanLine,
  Sun,
  ZapOff,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { manualPurchase } from '../lib/api'
import { isOnline } from '../lib/connectivity'
import { formatFigure, parseAmount } from '../lib/formatPrice'
import { toDateInputValue, todayInputValue } from '../lib/receiptDate'
import { isScanAlreadyLinked } from '../lib/scanAlreadyLinked'
import { storeKey } from '../lib/storeKey'
import type { PurchaseManualBody } from '../types'
import './ReceiptIllegibleSheet.css'
import { Sheet } from './Sheet'

type Editing = 'store' | 'date' | 'total' | null

interface Props {
  listId: string
  getToken: () => Promise<string>
  scanId: string
  photoStored: boolean
  rescuedStore: string | null
  rescuedDate: string | null
  rescuedTotal: number | null
  storeOptions: string[]
  displayStore: (raw: string) => string
  onClose: () => void
  onDone: (alreadySaved?: boolean) => void
  onRetakePhoto: () => void
  onDiscard: () => void
  showToast: (msg: string) => void
}

function formatDayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
  })
}

export function ReceiptIllegibleSheet({
  listId,
  getToken,
  scanId,
  photoStored,
  rescuedStore,
  rescuedDate,
  rescuedTotal,
  storeOptions,
  displayStore,
  onClose,
  onDone,
  onRetakePhoto,
  onDiscard,
  showToast,
}: Props) {
  const [store, setStore] = useState(rescuedStore ?? '')
  const [date, setDate] = useState(
    () => toDateInputValue(rescuedDate) || todayInputValue(),
  )
  const [totalText, setTotalText] = useState(() =>
    rescuedTotal != null ? formatFigure(rescuedTotal) : '',
  )
  const [editing, setEditing] = useState<Editing>(null)
  const [saving, setSaving] = useState(false)

  const stores = useMemo(() => {
    const seen = new Set<string>()
    const out: string[] = []
    for (const raw of storeOptions) {
      if (!raw) continue
      const key = storeKey(raw)
      if (!seen.has(key)) {
        seen.add(key)
        out.push(displayStore(raw))
      }
    }
    return out
  }, [storeOptions, displayStore])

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
        scan_id: scanId,
      }
      await manualPurchase(getToken, listId, body)
      onDone()
    } catch (err) {
      if (isScanAlreadyLinked(err)) {
        onDone(true)
        return
      }
      showToast('No se pudo guardar la compra')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet className="rill" label="No se lee el ticket" onClose={onClose} guard>
      <div className="modal-sheet__body">
        <div className="rill-head">
          <span className="rill-head__thumb" aria-hidden>
            <ImageOff size={20} strokeWidth={1.8} />
          </span>
          <span className="rill-head__text">
            <span className="rill-head__title">No se lee el ticket</span>
            <span className="rill-head__sub">
              {photoStored
                ? 'Se distinguen la tienda y el total; la foto se guarda con la compra'
                : 'Se distinguen la tienda y el total; la foto no se puede guardar'}
            </span>
          </span>
        </div>

        <div className="rill-card">
          <div className="rill-field">
            <span className="rill-field__label">Tienda</span>
            {editing === 'store' ? (
              <input
                className="rill-field__input"
                list="rill-stores"
                value={store}
                placeholder="Nombre de la tienda"
                autoFocus
                onChange={(e) => setStore(e.target.value)}
                onBlur={() => setEditing(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setEditing(null)
                }}
              />
            ) : (
              <button
                type="button"
                className="rill-pill"
                onClick={() => setEditing('store')}
              >
                {store.trim() || 'Poner tienda'}
                <ChevronDown size={12} strokeWidth={2} />
              </button>
            )}
            <datalist id="rill-stores">
              {stores.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>

          <div className="rill-field">
            <span className="rill-field__label">Fecha</span>
            {editing === 'date' ? (
              <input
                type="date"
                className="rill-field__input"
                value={date}
                max={todayInputValue()}
                autoFocus
                onChange={(e) => {
                  if (e.target.value) setDate(e.target.value)
                  setEditing(null)
                }}
                onBlur={() => setEditing(null)}
              />
            ) : (
              <button
                type="button"
                className="rill-pill"
                onClick={() => setEditing('date')}
              >
                {formatDayLabel(date)}
                <ChevronDown size={12} strokeWidth={2} />
              </button>
            )}
          </div>

          <div className="rill-field">
            <span className="rill-field__label">Total</span>
            {editing === 'total' ? (
              <span className="rill-total-edit">
                <input
                  className="rill-field__input rill-field__input--total"
                  inputMode="decimal"
                  value={totalText}
                  placeholder="0,00"
                  autoFocus
                  onChange={(e) => setTotalText(e.target.value)}
                  onBlur={() => setEditing(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setEditing(null)
                  }}
                />
                <span className="rill-total-edit__euro">€</span>
              </span>
            ) : (
              <button
                type="button"
                className="rill-pill rill-pill--total"
                onClick={() => setEditing('total')}
              >
                {totalText.trim() || '0,00'}
                {'\u00a0'}€
                <Pencil size={12} strokeWidth={2} />
              </button>
            )}
          </div>
        </div>

        <div className="rill-tips">
          <div className="rill-tips__eyebrow">Para que salga a la primera</div>
          <div className="rill-tips__list">
            <div className="rill-tip">
              <Sun size={15} strokeWidth={1.8} aria-hidden />
              <span>Sobre una superficie lisa y con luz de frente</span>
            </div>
            <div className="rill-tip">
              <ScanLine size={15} strokeWidth={1.8} aria-hidden />
              <span>Que quepa entero, del encabezado al total</span>
            </div>
            <div className="rill-tip">
              <ZapOff size={15} strokeWidth={1.8} aria-hidden />
              <span>Evita reflejos y sombras sobre el papel</span>
            </div>
          </div>
        </div>
      </div>

      <div className="rill-actions modal-sheet__foot">
        <button
          type="button"
          className="rill-btn rill-btn--primary"
          onClick={onRetakePhoto}
        >
          Repetir la foto
        </button>
        <button
          type="button"
          className="rill-btn rill-btn--secondary"
          onClick={save}
          disabled={saving}
        >
          <Pencil size={16} strokeWidth={1.8} aria-hidden />
          {saving ? 'Guardando…' : 'Guardar solo la tienda y el total'}
        </button>
        <button
          type="button"
          className="rill-btn rill-btn--tertiary"
          onClick={onDiscard}
        >
          Descartar
        </button>
      </div>
    </Sheet>
  )
}
