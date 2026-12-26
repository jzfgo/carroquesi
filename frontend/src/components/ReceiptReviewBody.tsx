import { CornerDownRight, Maximize2, Receipt, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { formatAmount } from '../lib/formatPrice'
import { toDateInputValue, withDatePart } from '../lib/receiptDate'
import {
  effectiveLineTotal,
  effectiveQuantityDisplay,
  isDiscountLine,
  isNamed,
  type LineState,
  type ReceiptLine,
} from '../lib/receiptReview'
import {
  DatePill,
  MissingToSaveNotice,
  PurchaseAmount,
  PurchaseHelp,
  PurchaseNotice,
  PurchaseRow,
  PurchaseSheetHead,
  PurchaseTable,
  PurchaseTableHead,
  PurchaseTotal,
  SavePurchaseButton,
  SecondaryButton,
  StorePill,
} from './PurchaseSheetParts'
import { ReceiptFileViewer } from './ReceiptFileViewer'
import { WeightChip } from './WeightChip'

const CUADRE_TOLERANCE = 0.02

interface Props {
  lines: ReceiptLine[]
  lineStates: LineState[]
  store: string | null
  receiptDate: string | null
  targeted?: boolean
  dateLocked?: boolean
  storeLocked?: boolean
  changeNotes?: (string | null)[]
  priorTotal?: number | null
  imageUrl?: string | null
  isPdf?: boolean
  pdfPages?: number | null
  storeOptions: string[]
  lineSum: number
  savedSum: number
  receiptTotal: number | null
  cuadreDiff: number | null
  includedCount: number
  canSave: boolean
  onToggleInclude: (index: number) => void
  onSetAll: (included: boolean) => void
  onOpenResolve: (index: number) => void
  weightChips?: boolean[]
  onScanLabel?: (index: number) => void
  onChangeDate: (raw: string | null) => void
  onChangeStore: (store: string | null) => void
  onAddStore: () => void
  onReReadReceipt: () => void
  onConfirm: () => void
}

function annotationText(ls: LineState): string {
  const r = ls.resolution
  if (r.kind === 'matched' || r.kind === 'linked') return r.itemName
  if (r.kind === 'created') return r.name
  return 'Asignar producto'
}

function annotationBrand(ls: LineState): string | null {
  const r = ls.resolution
  if (r.kind === 'matched' || r.kind === 'linked' || r.kind === 'created') {
    return r.brand
  }
  return null
}

export function ReceiptReviewBody({
  lines,
  lineStates,
  store,
  receiptDate,
  targeted = false,
  dateLocked = false,
  storeLocked = false,
  changeNotes,
  priorTotal = null,
  imageUrl,
  isPdf = false,
  pdfPages = null,
  storeOptions,
  lineSum,
  savedSum,
  receiptTotal,
  cuadreDiff,
  includedCount,
  canSave,
  onToggleInclude,
  onSetAll,
  onOpenResolve,
  weightChips,
  onScanLabel,
  onChangeDate,
  onChangeStore,
  onAddStore,
  onReReadReceipt,
  onConfirm,
}: Props) {
  const [lightbox, setLightbox] = useState(false)
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null)

  const selectableCount = lines.filter((l) => !isDiscountLine(l)).length
  const allIncluded = includedCount === selectableCount && includedCount > 0
  const matches = cuadreDiff != null && Math.abs(cuadreDiff) < CUADRE_TOLERANCE

  const thumb =
    imageUrl && imageUrl !== brokenUrl ? (
      <button
        type="button"
        className={`rss-thumb ${isPdf ? 'rss-thumb--pdfdoc' : ''}`}
        onClick={() => setLightbox(true)}
        aria-label={isPdf ? 'Ampliar el ticket' : 'Ampliar la foto del ticket'}
      >
        {isPdf ? (
          <>
            <Receipt size={20} />
            <span className="rss-thumb__pdf">PDF</span>
            {pdfPages != null && pdfPages > 1 && (
              <span className="rss-thumb__pages">{pdfPages} pág.</span>
            )}
          </>
        ) : (
          <img
            src={imageUrl}
            alt=""
            className="rss-thumb__img"
            onError={() => setBrokenUrl(imageUrl)}
          />
        )}
        <span className="rss-thumb__badge">
          <Maximize2 size={10} />
        </span>
      </button>
    ) : (
      <div className="rss-thumb rss-thumb--placeholder" aria-hidden="true">
        <Receipt size={20} />
        {isPdf && <span className="rss-thumb__pdf">PDF</span>}
      </div>
    )

  return (
    <>
      <PurchaseSheetHead
        title={targeted ? 'Añadir ticket a esta compra' : 'Revisar ticket'}
        leading={thumb}
      >
        <StorePill
          options={storeOptions}
          value={store ?? ''}
          locked={storeLocked}
          onSelect={(next) => onChangeStore(next || null)}
          onAddNew={onAddStore}
        />
        <DatePill
          value={toDateInputValue(receiptDate)}
          locked={dateLocked}
          onChange={(day) =>
            onChangeDate(day ? withDatePart(receiptDate, day) : null)
          }
        />
      </PurchaseSheetHead>

      <PurchaseTable checks className="rss-body modal-sheet__body">
        <PurchaseTableHead
          count={lines.length}
          leading={
            <button
              type="button"
              role="checkbox"
              aria-checked={allIncluded}
              className={`rss-selectall ${allIncluded ? 'rss-selectall--on' : ''}`}
              onClick={() => onSetAll(!allIncluded)}
              aria-label={
                allIncluded ? 'Deseleccionar todo' : 'Seleccionar todo'
              }
            />
          }
        />

        {lines.map((line, i) => {
          const ls = lineStates[i]
          const named = isNamed(ls.resolution)
          const brand = annotationBrand(ls)
          const discount = isDiscountLine(line)
          const weightChip = !!weightChips?.[i] && !!onScanLabel
          return (
            <PurchaseRow
              key={i}
              off={!ls.included}
              disabled={discount}
              onOpen={() => onOpenResolve(i)}
              leading={
                <label className="rss-row__hit">
                  <input
                    type="checkbox"
                    className="rss-row__check"
                    checked={ls.included}
                    disabled={discount}
                    onChange={() => onToggleInclude(i)}
                    aria-label={`Guardar «${line.receipt_name}»`}
                  />
                </label>
              }
              product={
                <>
                  <span className="rss-ocr">{line.receipt_name}</span>
                  {discount ? (
                    <span className="rss-annot rss-annot--off">
                      descuento · no se guarda
                    </span>
                  ) : ls.included ? (
                    <span
                      className={`rss-annot ${named ? 'rss-annot--solid' : 'rss-annot--dashed'}`}
                    >
                      <CornerDownRight
                        size={12}
                        className="rss-annot__elbow"
                        aria-hidden
                      />
                      {named && (
                        <span className="sr-only">se guarda como </span>
                      )}
                      <span className="rss-annot__name">
                        {annotationText(ls)}
                      </span>
                      {brand && (
                        <span className="rss-annot__brand">{brand}</span>
                      )}
                      {changeNotes?.[i] && (
                        <span className="rss-annot__change">
                          {changeNotes[i]}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="rss-annot rss-annot--off">
                      no se guarda
                    </span>
                  )}
                </>
              }
              qty={weightChip ? '' : effectiveQuantityDisplay(line, ls)}
              amount={<PurchaseAmount value={effectiveLineTotal(line, ls)} />}
              chip={
                weightChip && (
                  <WeightChip
                    lineName={line.receipt_name}
                    onClick={() => onScanLabel!(i)}
                  />
                )
              }
            />
          )
        })}

        {receiptTotal == null ? (
          <PurchaseTotal label="Suma de líneas" value={lineSum} />
        ) : (
          <PurchaseTotal
            value={receiptTotal}
            status={matches}
            mark={
              matches && (
                <>
                  <span className="rss-cuadre__disc rss-cuadre__disc--ok" />
                  <span className="sr-only">cuadra con la suma de líneas</span>
                </>
              )
            }
          />
        )}
        <PurchaseHelp>
          Toca una línea para asignarla o corregirla. Una línea desmarcada no se
          guarda, pero sigue sumando para el cuadre.
        </PurchaseHelp>
      </PurchaseTable>

      <div className="psheet-foot modal-sheet__foot">
        {targeted &&
          priorTotal != null &&
          receiptTotal != null &&
          Math.abs(priorTotal - receiptTotal) >= 0.005 && (
            <div className="rss-totalchange" role="status">
              El total guardado pasa de {formatAmount(priorTotal)} a{' '}
              {formatAmount(receiptTotal)}
            </div>
          )}
        {receiptTotal != null && !matches && (
          <PurchaseNotice
            tone="info"
            title={`${cuadreDiff != null && cuadreDiff < 0 ? 'Faltan' : 'Sobran'} ${formatAmount(Math.abs(cuadreDiff ?? 0))} para cuadrar`}
          >
            Suma de líneas {formatAmount(lineSum)} · total leído{' '}
            {formatAmount(receiptTotal)}. Puede ser un descuento o una línea que
            no se ha leído bien.
          </PurchaseNotice>
        )}
        <MissingToSaveNotice
          store={store == null}
          date={receiptDate == null}
          unnamedLines={
            lineStates.filter((ls) => ls.included && !isNamed(ls.resolution))
              .length
          }
          nothingToSave={includedCount === 0 ? 'ticket' : null}
        />

        <SavePurchaseButton
          sum={savedSum}
          disabled={!canSave}
          onClick={onConfirm}
        />
        <SecondaryButton onClick={onReReadReceipt}>
          <RefreshCw size={15} /> Volver a leer el ticket
        </SecondaryButton>
      </div>

      {lightbox && imageUrl && (
        <ReceiptFileViewer
          url={imageUrl}
          contentType={isPdf ? 'application/pdf' : 'image/jpeg'}
          pages={isPdf ? pdfPages : null}
          onClose={() => setLightbox(false)}
        />
      )}
    </>
  )
}
