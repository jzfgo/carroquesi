import { Check, CircleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getLabel } from '../lib/api'
import { isOnline } from '../lib/connectivity'
import { formatAmount, savedPercent } from '../lib/formatPrice'
import {
  labelAgrees,
  labelPricePerKg,
  labelTotal,
  readPriceBefore,
} from '../lib/weighedLabel'
import type { LabelRead } from '../types'
import './LabelScanFlow.css'
import { LabelScanner } from './LabelScanner'

export interface UsedLabel {
  code: string
  label: LabelRead
  priceBefore: number | null
}

export type LabelScanPhase = 'scanning' | 'reading' | 'read' | 'error'

interface Props {
  getToken: () => Promise<string>
  store: string | null
  lineName: string
  lineTotal: number | null
  usedOn: (code: string) => string | null
  showToast: (message: string) => void
  onUse: (used: UsedLabel) => void
  onManual: () => void
  onCancel: () => void
  onPhaseChange?: (phase: LabelScanPhase) => void
}

type Step =
  | { kind: 'scanning' }
  | { kind: 'reading' }
  | { kind: 'read'; code: string; label: LabelRead }
  | { kind: 'error' }

const OFFLINE_TOAST = 'Sin conexión'

export function LabelScanFlow({
  getToken,
  store,
  lineName,
  lineTotal,
  usedOn,
  showToast,
  onUse,
  onManual,
  onCancel,
  onPhaseChange,
}: Props) {
  const [step, setStep] = useState<Step>({ kind: 'scanning' })
  const [beforeText, setBeforeText] = useState('')
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])

  function go(next: Step) {
    setStep(next)
    onPhaseChange?.(next.kind)
  }

  async function decode(code: string | null) {
    if (code == null) {
      go({ kind: 'error' })
      return
    }
    if (!isOnline()) {
      showToast(OFFLINE_TOAST)
      onCancel()
      return
    }
    go({ kind: 'reading' })
    try {
      const label = await getLabel(getToken, code, store)
      if (!aliveRef.current) return
      const givesWeight =
        label?.weight_g != null && label.price_per_kg_cents != null
      go(givesWeight ? { kind: 'read', code, label } : { kind: 'error' })
    } catch (err) {
      if (!aliveRef.current) return
      if (err instanceof TypeError) {
        showToast(OFFLINE_TOAST)
        onCancel()
      } else {
        go({ kind: 'error' })
      }
    }
  }

  const rescan = () => {
    setBeforeText('')
    go({ kind: 'scanning' })
  }

  if (step.kind === 'scanning') {
    return (
      <LabelScanner
        lineName={lineName}
        lineTotal={lineTotal}
        onDetect={(code) => void decode(code)}
        onClose={onCancel}
      />
    )
  }

  if (step.kind === 'reading') {
    return <div className="label-read" aria-busy="true" />
  }

  if (step.kind === 'error') {
    return (
      <div className="label-read modal-sheet__view">
        <div className="modal-sheet__body">
          <div className="label-read__head">
            <h2 className="label-read__title">No reconozco esta etiqueta</h2>
          </div>
          <p className="label-read__text">
            Puede que el código esté arrugado, mojado o tapado por otra
            pegatina. Si no, escribe el peso y el precio tú.
          </p>
        </div>
        <div className="label-read__actions modal-sheet__foot">
          <button
            type="button"
            className="label-read__primary"
            onClick={rescan}
          >
            Reintentar
          </button>
          <button
            type="button"
            className="label-read__secondary"
            onClick={onManual}
          >
            Escribir a mano
          </button>
        </div>
      </div>
    )
  }

  const { code, label } = step
  const mismatch = lineTotal != null && !labelAgrees(label, lineTotal)
  const repeatedOn = usedOn(code)
  const warn = mismatch || repeatedOn != null
  const paid = lineTotal ?? labelTotal(label)
  const kilos = label.weight_g! / 1000
  const paidPerKg =
    lineTotal == null || labelAgrees(label, lineTotal)
      ? labelPricePerKg(label)
      : lineTotal / kilos
  const before = label.reduced
    ? readPriceBefore(beforeText, paid, kilos, paidPerKg)
    : null
  const refused = before != null && !before.valid
  const use = () =>
    onUse({
      code,
      label,
      priceBefore: before?.valid ? before.total / kilos : null,
    })

  return (
    <div className="label-read modal-sheet__view">
      <div className="label-read__head">
        <h2 className="label-read__title">
          {warn ? 'Revisa la etiqueta' : 'Etiqueta leída'}
        </h2>
        <p className="label-read__sub">
          {lineName}
          {lineTotal != null && (
            <>
              {' '}
              · línea del ticket{' '}
              <span className="label-read__num">{formatAmount(lineTotal)}</span>
            </>
          )}
        </p>
      </div>

      <div className="label-read__body modal-sheet__body">
        <div className="label-figs">
          <div className="label-figs__cell">
            <span className="label-figs__cap">Peso</span>
            <span className="label-figs__fig">
              {(label.weight_g! / 1000).toFixed(3).replace('.', ',')}
              <small>kg</small>
            </span>
          </div>
          <div className="label-figs__cell">
            <span className="label-figs__cap">Precio / kg</span>
            <span className="label-figs__fig">
              {formatAmount(labelPricePerKg(label))}
            </span>
          </div>
          <div className="label-figs__cell">
            <span className="label-figs__cap">Total</span>
            <span className="label-figs__fig">
              {formatAmount(labelTotal(label))}
            </span>
          </div>
        </div>

        {label.reduced && (
          <div className="label-before">
            <p className="label-before__text">
              Este precio está bajado. Si ves el precio anterior en la etiqueta
              de debajo, escríbelo.
            </p>
            <label className="label-before__field">
              <span className="label-before__label">
                Precio anterior{' '}
                <span className="label-before__optional">· opcional</span>
              </span>
              <span
                className={`label-before__input${refused ? ' label-before__input--refused' : ''}`}
              >
                <input
                  aria-label="Precio anterior"
                  aria-invalid={refused}
                  inputMode="decimal"
                  placeholder="0,00"
                  value={beforeText}
                  onChange={(e) => setBeforeText(e.target.value)}
                />
                <span aria-hidden>€</span>
              </span>
            </label>
            {refused && (
              <p className="label-before__refused" role="alert">
                <CircleAlert size={15} aria-hidden />
                {Number.isNaN(before.total) ? (
                  <span>Revisa la cifra o déjalo vacío.</span>
                ) : (
                  <span>
                    Es menos de lo que pagaste (
                    <span className="label-read__num label-read__num--strong">
                      {formatAmount(paid)}
                    </span>
                    ). Revisa la cifra o déjalo vacío.
                  </span>
                )}
              </p>
            )}
            {before?.valid && (
              <div className="label-before__figs">
                <span className="label-before__cell">
                  <span className="label-figs__cap">Antes / kg</span>
                  <span className="label-before__fig">
                    {formatAmount(before.total / kilos)}
                  </span>
                </span>
                <span className="label-before__cell">
                  <span className="label-figs__cap">Menos</span>
                  <span className="label-before__fig">
                    {formatAmount(before.total - paid)}
                  </span>
                  <span className="label-read__small">
                    un {savedPercent(before.total, paid)}
                    {' '}%
                  </span>
                </span>
              </div>
            )}
          </div>
        )}
        {before?.valid && lineTotal == null && (
          <p className="label-read__small">
            El importe es lo que pagaste. El precio anterior se guarda al lado.
          </p>
        )}

        {warn ? (
          <div className="label-read__warn">
            <CircleAlert size={18} aria-hidden />
            <span>
              {mismatch && (
                <span>
                  La etiqueta dice{' '}
                  <span className="label-read__num label-read__num--strong">
                    {formatAmount(labelTotal(label))}
                  </span>{' '}
                  y esta línea{' '}
                  <span className="label-read__num label-read__num--strong">
                    {formatAmount(lineTotal!)}
                  </span>
                  . Puede que sea otro artículo.
                </span>
              )}
              {mismatch && repeatedOn != null && ' '}
              {repeatedOn != null && (
                <span>
                  Esta etiqueta ya está en otra línea de {repeatedOn}. Puede ser
                  la misma etiqueta dos veces, o dos artículos que pesan y
                  cuestan lo mismo.
                </span>
              )}
            </span>
          </div>
        ) : (
          lineTotal != null && (
            <>
              <div className="label-read__ok">
                <span className="label-read__disc" aria-hidden>
                  <Check size={12} strokeWidth={3} />
                </span>
                Cuadra con el ticket
              </div>
              <p className="label-read__small">
                La línea guarda el peso y el precio por kilo. El importe sigue
                siendo el del ticket.
              </p>
            </>
          )
        )}
      </div>

      <div className="modal-sheet__foot">
        <div className="label-read__actions">
          {warn ? (
            <>
              <button
                type="button"
                className="label-read__primary"
                onClick={rescan}
              >
                Volver a escanear
              </button>
              <button
                type="button"
                className="label-read__secondary"
                onClick={use}
                disabled={refused}
              >
                Usarla de todas formas
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="label-read__primary"
                onClick={use}
                disabled={refused}
              >
                Usar en esta línea
              </button>
              <button
                type="button"
                className="label-read__secondary"
                onClick={rescan}
              >
                Volver a escanear
              </button>
            </>
          )}
        </div>
        {refused ? (
          <p className="label-read__small label-read__small--foot">
            Con una cifra imposible no se guarda nada hasta corregirla o
            borrarla.
          </p>
        ) : warn && lineTotal != null ? (
          <p className="label-read__small label-read__small--foot">
            Usarla guarda el peso y el €/kg. El importe sigue siendo el del
            ticket.
          </p>
        ) : (
          label.reduced &&
          before == null && (
            <p className="label-read__small label-read__small--foot">
              Sin precio anterior, la línea guarda lo que pagaste.
            </p>
          )
        )}
      </div>
    </div>
  )
}
