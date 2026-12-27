import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getLabel } from '../lib/api'
import { reportRequestOutcome } from '../lib/connectivity'
import type { ItemRef } from '../lib/receiptReview'
import type { LabelRead, ReceiptScanResult, Suggestion } from '../types'
import ReceiptScanSheet from './ReceiptScanSheet'
import { ADD_STORE } from './StoreSelect'

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  getLabel: vi.fn(),
}))

vi.mock('./BarcodeScanner', () => ({
  BarcodeScanner: ({
    onResult,
    onNotFound,
    onError,
    onClose,
  }: {
    onResult: (product: {
      ean: string
      name: string | null
      brand: string | null
      stores: string[]
      pack: null
      list_pack: null
    }) => void
    onNotFound: (ean: string) => void
    onError: (message: string) => void
    onClose: () => void
  }) => (
    <div data-testid="barcode-scanner">
      <button
        onClick={() =>
          onResult({
            ean: '8410000000123',
            name: 'Cacahuetes',
            brand: 'Frit',
            stores: [],
            pack: null,
            list_pack: null,
          })
        }
      >
        leer código
      </button>
      <button
        onClick={() =>
          onResult({
            ean: '8410000000456',
            name: null,
            brand: 'Frit',
            stores: [],
            pack: null,
            list_pack: null,
          })
        }
      >
        leer código sin nombre
      </button>
      <button onClick={() => onNotFound('8410000000999')}>no encontrado</button>
      <button onClick={() => onError('Error al buscar el producto')}>
        error escáner
      </button>
      <button onClick={onClose}>Cerrar código</button>
    </div>
  ),
}))

vi.mock('./LabelScanner', () => ({
  LabelScanner: ({
    onDetect,
    onClose,
  }: {
    onDetect: (code: string | null) => void
    onClose: () => void
  }) => (
    <div>
      <button onClick={() => onDetect('230123450063600900005724')}>
        leer etiqueta
      </button>
      <button onClick={onClose}>Cerrar escáner</button>
    </div>
  ),
}))

vi.mock('../lib/pdfjs', () => ({
  getPdfjs: vi.fn(async () => ({
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 3,
        getPage: async () => ({
          getViewport: () => ({ width: 100, height: 140 }),
          render: () => ({ promise: Promise.resolve() }),
        }),
      }),
      destroy: () => undefined,
    }),
  })),
}))

const RECEIPT_AT = new Date(2026, 3, 11).toISOString()

function makeResult(
  overrides: Partial<ReceiptScanResult> = {},
): ReceiptScanResult {
  return {
    scan_id: 'scan-1',
    store: 'Mercadona',
    receipt_date: RECEIPT_AT,
    receipt_total: 9.45,
    target_purchase: null,
    photo_stored: true,
    photo_storage_enabled: true,
    matched: [
      {
        receipt_name: 'BEBIDA ALMENDRAS 0%',
        item_id: 'item-1',
        item_name: 'Bebida de almendra 0% azúcares',
        price_type: 'UNIT',
        unit_price: 1.15,
        quantity: null,
        line_total: 1.15,
        pack: null,
      },
      {
        receipt_name: 'BACON LONCHAS',
        item_id: 'item-2',
        item_name: 'Bacon lonchas',
        price_type: 'KILOGRAM',
        unit_price: 11.4,
        quantity: 0.202,
        line_total: 2.3,
        pack: null,
      },
      {
        receipt_name: 'YOGUR NATURAL',
        item_id: 'item-3',
        item_name: 'Yogur natural',
        price_type: 'MULTI',
        unit_price: 0.95,
        quantity: 3,
        line_total: 2.85,
        pack: null,
      },
    ],
    unmatched: [
      {
        receipt_name: 'MANI DULCE',
        price_type: 'UNIT',
        unit_price: 3.15,
        quantity: null,
        line_total: 3.15,
        pack: null,
        suggested_item_id: null,
      },
    ],
    ...overrides,
  }
}

const candidateItems: ItemRef[] = [
  {
    id: 'item-1',
    name: 'Bebida de almendra 0% azúcares',
    purchased: true,
    purchased_at: '2026-04-11T15:00:00',
    brand: null,
    stores: ['Mercadona'],
    quantity: null,
    price: null,
    price_per: null,
    purchased_quantity: null,
    ean: null,
    bought_by_weight: false,
    pack: null,
  },
  {
    id: 'item-2',
    name: 'Bacon lonchas',
    purchased: true,
    purchased_at: '2026-04-11T15:00:00',
    brand: null,
    stores: ['Mercadona'],
    quantity: null,
    price: null,
    price_per: null,
    purchased_quantity: null,
    ean: null,
    bought_by_weight: false,
    pack: null,
  },
  {
    id: 'item-3',
    name: 'Yogur natural',
    purchased: false,
    purchased_at: null,
    brand: null,
    stores: [],
    quantity: null,
    price: null,
    price_per: null,
    purchased_quantity: null,
    ean: null,
    bought_by_weight: false,
    pack: null,
  },
  {
    id: 'item-4',
    name: 'Maní dulce',
    purchased: false,
    purchased_at: null,
    brand: null,
    stores: [],
    quantity: null,
    price: null,
    price_per: null,
    purchased_quantity: null,
    ean: null,
    bought_by_weight: false,
    pack: null,
  },
]

type SheetProps = Parameters<typeof ReceiptScanSheet>[0]

function renderSheet(overrides: Partial<SheetProps> = {}) {
  const onConfirm = vi.fn<SheetProps['onConfirm']>(async () => true)
  const onClose = vi.fn()
  const onReReadReceipt = vi.fn()
  const showToast = vi.fn()
  const result = makeResult()
  const sheet = (changes: Partial<SheetProps> = {}) => (
    <ReceiptScanSheet
      result={result}
      candidateItems={candidateItems}
      store="Mercadona"
      getToken={() => Promise.resolve('t')}
      showToast={showToast}
      onConfirm={onConfirm}
      onClose={onClose}
      onReReadReceipt={onReReadReceipt}
      {...overrides}
      {...changes}
    />
  )
  const { rerender } = render(sheet())
  const update = (changes: Partial<SheetProps>) => rerender(sheet(changes))
  return { onConfirm, onClose, onReReadReceipt, showToast, update }
}

const saveButton = () => screen.getByRole('button', { name: /Guardar compra/ })
const openRow = (raw: string) =>
  screen.getByRole('button', { name: new RegExp(`^${raw}`) })

describe('ReceiptScanSheet — review list (13a)', () => {
  it('renders one list in ticket order with the raw OCR line as primary', () => {
    renderSheet()
    expect(screen.getByText('BEBIDA ALMENDRAS 0%')).toBeInTheDocument()
    expect(screen.getByText('BACON LONCHAS')).toBeInTheDocument()
    expect(screen.getByText('MANI DULCE')).toBeInTheDocument()
  })

  it('shows matched lines solid (item name) and unmatched as the dashed CTA', () => {
    renderSheet()
    expect(
      screen.getByText('Bebida de almendra 0% azúcares'),
    ).toBeInTheDocument()
    expect(screen.getByText('Asignar producto')).toBeInTheDocument()
  })

  it('checks every line by default', () => {
    renderSheet()
    const checks = screen
      .getAllByRole('checkbox')
      .filter((c) => (c as HTMLInputElement).type === 'checkbox')
    expect(checks).toHaveLength(4)
    checks.forEach((c) => expect(c).toBeChecked())
  })

  it('renders the store and date as set controls', () => {
    renderSheet()
    expect(screen.getByText('Mercadona')).toBeInTheDocument()
    expect(screen.queryByText('Poner fecha')).not.toBeInTheDocument()
    expect(screen.queryByText('Poner tienda')).not.toBeInTheDocument()
  })

  it('shows per-line quantity and price', () => {
    renderSheet()
    expect(screen.getByText('202 g')).toBeInTheDocument()
    expect(screen.getByText('2,85 €')).toBeInTheDocument()
    expect(screen.getByText('3,15 €')).toBeInTheDocument()
  })
})

describe('ReceiptScanSheet — cuadre', () => {
  it('shows the green Total when the line-sum matches the paper', () => {
    renderSheet()
    expect(screen.getByText('Total')).toBeInTheDocument()
    expect(screen.queryByText(/para cuadrar/)).not.toBeInTheDocument()
  })

  it('shows the cuadre card when the line-sum falls short', () => {
    renderSheet({ result: makeResult({ receipt_total: 9.87 }) })
    expect(screen.getByText(/Faltan 0,42 € para cuadrar/)).toBeInTheDocument()
    expect(
      screen.getByText(/Suma de líneas 9,45 € · total leído 9,87 €/),
    ).toBeInTheDocument()
  })

  it('a cuadre that does not match informs, but never blocks the save', () => {
    renderSheet({ result: makeResult({ receipt_total: 9.87 }) })
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    expect(screen.getByText(/para cuadrar/)).toBeInTheDocument()
    expect(
      screen.queryByText(/para guardar esta compra/),
    ).not.toBeInTheDocument()
    expect(saveButton()).toBeEnabled()
  })

  it('shows a signed overshoot when the line-sum exceeds the paper', () => {
    renderSheet({ result: makeResult({ receipt_total: 9.0 }) })
    expect(screen.getByText(/Sobran 0,45 € para cuadrar/)).toBeInTheDocument()
  })

  it('keeps the cuadre green from all lines while the button saves only checked', () => {
    renderSheet()
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    expect(screen.queryByText(/para cuadrar/)).not.toBeInTheDocument()
    expect(saveButton()).toHaveTextContent('6,30')
  })
})

describe('ReceiptScanSheet — save gating', () => {
  it('blocks save while a checked line is still unnamed', () => {
    renderSheet()
    expect(saveButton()).toBeDisabled()
    expect(screen.getByText(/para guardar esta compra/)).toHaveTextContent(
      'Asigna un producto a 1 línea para guardar esta compra',
    )
  })

  it('enables save once the unnamed line is unchecked', () => {
    renderSheet()
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    expect(saveButton()).toBeEnabled()
    expect(
      screen.queryByText(/para guardar esta compra/),
    ).not.toBeInTheDocument()
  })

  it('blocks save without a date', () => {
    renderSheet({ result: makeResult({ receipt_date: null }) })
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    expect(screen.getByText('Poner fecha')).toBeInTheDocument()
    expect(saveButton()).toBeDisabled()
    expect(screen.getByText(/para guardar esta compra/)).toHaveTextContent(
      'Indica la fecha para guardar esta compra',
    )
  })

  it('blocks save without a store', () => {
    renderSheet({
      store: null,
      result: makeResult({ store: null }),
    })
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    expect(screen.getByText('Poner tienda')).toBeInTheDocument()
    expect(saveButton()).toBeDisabled()
    expect(screen.getByText(/para guardar esta compra/)).toHaveTextContent(
      'Indica la tienda para guardar esta compra',
    )
  })

  it('names everything missing in one warning', () => {
    renderSheet({
      store: null,
      result: makeResult({ store: null, receipt_date: null }),
    })
    expect(screen.getByText(/para guardar esta compra/)).toHaveTextContent(
      'Indica la tienda y la fecha y asigna un producto a 1 línea para guardar esta compra',
    )
  })

  it('the head checkbox clears every line and disables save', () => {
    renderSheet()
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Deseleccionar todo' }),
    )
    const checks = screen
      .getAllByRole('checkbox')
      .filter((c) => (c as HTMLInputElement).type === 'checkbox')
    checks.forEach((c) => expect(c).not.toBeChecked())
    expect(saveButton()).toBeDisabled()
    expect(screen.getByText(/para guardar esta compra/)).toHaveTextContent(
      'Marca al menos una línea para guardar esta compra',
    )
  })

  it('offers the list stores in the store pill, and «+ otra» adds one', () => {
    renderSheet({
      store: null,
      result: makeResult({ store: null }),
      storeOptions: ['Lidl', 'Mercadona'],
    })
    const pill = screen.getByRole('combobox', { name: 'Tienda' })
    fireEvent.change(pill, { target: { value: 'Lidl' } })
    expect(pill).toHaveValue('Lidl')

    fireEvent.change(pill, { target: { value: ADD_STORE } })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    fireEvent.change(screen.getByPlaceholderText('Nombre de la tienda'), {
      target: { value: 'Frutería Paqui' },
    })
    fireEvent.click(screen.getByText('Usar esta tienda'))
    expect(screen.getByRole('combobox', { name: 'Tienda' })).toHaveValue(
      'Frutería Paqui',
    )
  })

  it('never offers a store too long to save', () => {
    const tooLong = 'A'.repeat(101)
    renderSheet({
      store: tooLong,
      storeOptions: [tooLong, 'Lidl'],
    })
    const pill = screen.getByRole('combobox', { name: 'Tienda' })
    expect(screen.getByText('Poner tienda')).toBeInTheDocument()
    expect(saveButton()).toBeDisabled()
    expect(
      Array.from((pill as HTMLSelectElement).options, (o) => o.value),
    ).toEqual(expect.arrayContaining(['Lidl', 'Mercadona']))
    expect(screen.queryByText(tooLong)).not.toBeInTheDocument()
  })

  it('stops a new store at the longest name the API takes', () => {
    renderSheet()
    fireEvent.change(screen.getByRole('combobox', { name: 'Tienda' }), {
      target: { value: ADD_STORE },
    })
    expect(screen.getByPlaceholderText('Nombre de la tienda')).toHaveAttribute(
      'maxlength',
      '100',
    )
  })

  it('stops the new product text, brand included, at the API limit of a name', () => {
    renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    expect(screen.getByPlaceholderText(/Nombre del producto/)).toHaveAttribute(
      'maxlength',
      '200',
    )
  })

  it('the date pill sets the receipt date', () => {
    renderSheet({ result: makeResult({ receipt_date: null }) })
    fireEvent.change(screen.getByLabelText('Fecha'), {
      target: { value: '2026-07-14' },
    })
    expect(screen.queryByText('Poner fecha')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Fecha')).toHaveValue('2026-07-14')
  })
})

describe('ReceiptScanSheet — save payload', () => {
  it('sends patches for matched lines and the date/store meta', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches, mappings, newItems, meta] = onConfirm.mock.calls[0]
    expect(patches).toHaveLength(3)
    expect(patches[0]).toMatchObject({ item_id: 'item-1', price: 1.15 })
    expect(patches.find((p) => p.item_id === 'item-2')).toMatchObject({
      price_per: 'KILOGRAM',
      quantity: '202g',
    })
    expect(newItems).toHaveLength(0)
    expect(mappings).toHaveLength(3)
    expect(mappings[0]).toMatchObject({
      store: 'Mercadona',
      receipt_name: 'BEBIDA ALMENDRAS 0%',
      item_name: 'Bebida de almendra 0% azúcares',
    })
    expect(meta).toEqual({ receiptDate: RECEIPT_AT, store: 'Mercadona' })
  })

  it('saves a line whose name is too long to learn, without its mapping', async () => {
    const [first, ...rest] = makeResult().matched
    const { onConfirm } = renderSheet({
      result: makeResult({
        matched: [{ ...first, receipt_name: 'A'.repeat(201) }, ...rest],
      }),
    })
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches, mappings] = onConfirm.mock.calls[0]
    expect(patches).toHaveLength(3)
    expect(mappings.map((m) => m.receipt_name)).toEqual([
      'BACON LONCHAS',
      'YOGUR NATURAL',
    ])
  })

  it('re-enables save when the submit resolves false', async () => {
    renderSheet({
      onConfirm: vi.fn<SheetProps['onConfirm']>(async () => false),
    })
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(saveButton()).toBeEnabled())
  })
})

describe('ReceiptScanSheet — re-read', () => {
  it('"Volver a leer el ticket" calls onReReadReceipt', () => {
    const { onReReadReceipt } = renderSheet()
    fireEvent.click(screen.getByRole('button', { name: /Volver a leer/ }))
    expect(onReReadReceipt).toHaveBeenCalledTimes(1)
  })
})

describe('ReceiptScanSheet — thumbnail', () => {
  it('falls back to the icon when the browser cannot show the photo', () => {
    renderSheet({ imageUrl: 'blob:heic' })
    fireEvent.error(document.querySelector('.rss-thumb__img')!)
    expect(
      screen.queryByRole('button', { name: 'Ampliar la foto del ticket' }),
    ).not.toBeInTheDocument()
    expect(document.querySelector('.rss-thumb__img')).toBeNull()
    expect(document.querySelector('.rss-thumb--placeholder')).not.toBeNull()
  })

  it('shows a new photo after one the browser could not show', () => {
    const { update } = renderSheet({ imageUrl: 'blob:heic' })
    fireEvent.error(document.querySelector('.rss-thumb__img')!)
    update({ imageUrl: 'blob:jpeg' })
    expect(
      screen.getByRole('button', { name: 'Ampliar la foto del ticket' }),
    ).toBeInTheDocument()
    expect(document.querySelector('.rss-thumb__img')).toHaveAttribute(
      'src',
      'blob:jpeg',
    )
  })

  it('renders an image thumbnail when given an imageUrl', () => {
    renderSheet({ imageUrl: 'blob:fake' })
    expect(
      screen.getByRole('button', { name: 'Ampliar la foto del ticket' }),
    ).toBeInTheDocument()
  })

  it('shows a static PDF badge when the file URL is missing', () => {
    renderSheet({ imageUrl: null, isPdf: true })
    expect(screen.getByText('PDF')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Ampliar el ticket' }),
    ).not.toBeInTheDocument()
  })

  it('prints the page count on the PDF badge when it has several', () => {
    renderSheet({ imageUrl: 'blob:fake', isPdf: true, pdfPages: 3 })
    expect(screen.getByText('PDF')).toBeInTheDocument()
    expect(screen.getByText('3 pág.')).toBeInTheDocument()
  })

  it('omits the count on a single-page or uncounted PDF', () => {
    renderSheet({ imageUrl: 'blob:fake', isPdf: true, pdfPages: null })
    expect(screen.getByText('PDF')).toBeInTheDocument()
    expect(screen.queryByText(/pág\./)).not.toBeInTheDocument()
  })

  it('omits the count when the PDF has exactly one page', () => {
    renderSheet({ imageUrl: 'blob:fake', isPdf: true, pdfPages: 1 })
    expect(screen.getByText('PDF')).toBeInTheDocument()
    expect(screen.queryByText(/pág\./)).not.toBeInTheDocument()
  })

  it('tapping the PDF thumb opens the pager on the file', async () => {
    renderSheet({ imageUrl: 'blob:fake-pdf', isPdf: true, pdfPages: 3 })
    fireEvent.click(screen.getByRole('button', { name: 'Ampliar el ticket' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ticket' })
    await waitFor(() =>
      expect(dialog.querySelectorAll('.rfv__page')).toHaveLength(3),
    )
    expect(screen.getByText('1 / 3')).toBeInTheDocument()
  })
})

const targetItems: ItemRef[] = [
  { ...candidateItems[0], price: null, price_per: null },
  {
    ...candidateItems[1],
    price: 11.4,
    price_per: 'KILOGRAM',
    purchased_quantity: '202g',
  },
  { ...candidateItems[2], price: 1.2, price_per: null },
]

const target = {
  purchaseId: 'trip-1',
  store: 'Mercadona',
  date: '2026-04-11',
  total: 9.45,
}

function renderTargeted(overrides: Partial<SheetProps> = {}) {
  return renderSheet({
    candidateItems: targetItems,
    target,
    ...overrides,
  })
}

describe('ReceiptScanSheet — targeted attach (25b)', () => {
  it('titles the review as completing the purchase', () => {
    renderTargeted()
    expect(
      screen.getByRole('heading', { name: 'Añadir ticket a esta compra' }),
    ).toBeInTheDocument()
  })

  it('asks for a store when the one on record is too long to save', () => {
    renderTargeted({ target: { ...target, store: 'A'.repeat(101) } })
    expect(screen.getByRole('combobox', { name: 'Tienda' })).toBeEnabled()
    expect(document.querySelectorAll('.psheet-pill--locked')).toHaveLength(1)
  })

  it('locks the store and date pills to the record', () => {
    renderTargeted()
    expect(screen.getByText('Mercadona').closest('button')).toBeNull()
    const dateEl = document.querySelectorAll('.psheet-pill--locked')[1]
    expect(dateEl?.closest('button')).toBeNull()
    expect(document.querySelectorAll('.psheet-pill--locked')).toHaveLength(2)
  })

  it('keeps the store pill editable when the purchase has none', () => {
    renderTargeted({ target: { ...target, store: null }, store: 'Lidl' })
    expect(screen.getByRole('combobox', { name: 'Tienda' })).toHaveValue('Lidl')
  })

  it('annotates each line as fill, correction, or no-op', () => {
    renderTargeted()
    expect(screen.getByText('completa el precio')).toBeInTheDocument()
    expect(screen.getByText('era 1,20 €/UD')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: /BACON LONCHAS/ }))
    expect(screen.getByText('sin cambios')).toBeInTheDocument()
  })

  it('starts a no-op line unchecked so the save counts stay honest', () => {
    renderTargeted()
    expect(
      screen.getByRole('checkbox', { name: /BACON LONCHAS/ }),
    ).not.toBeChecked()
    expect(
      screen.getByRole('checkbox', { name: /BEBIDA ALMENDRAS/ }),
    ).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /YOGUR/ })).toBeChecked()
  })

  it('announces a differing paper total before it replaces the recorded one', () => {
    renderTargeted({ target: { ...target, total: 10 } })
    expect(
      screen.getByText(/El total guardado pasa de 10,00 € a 9,45 €/),
    ).toBeInTheDocument()
  })

  it('says nothing about the total when the paper agrees', () => {
    renderTargeted()
    expect(screen.queryByText(/El total guardado/)).not.toBeInTheDocument()
  })

  it('confirm meta carries the locked store and date', async () => {
    const { onConfirm } = renderTargeted()
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [, , , meta] = onConfirm.mock.calls[0]
    expect(meta).toEqual({ receiptDate: '2026-04-11', store: 'Mercadona' })
  })
})

describe('ReceiptScanSheet — targeted resolve (JAV-232)', () => {
  const partner: ItemRef = {
    ...candidateItems[3],
    id: 'item-4',
    name: 'Cacahuetes garrapiñados',
    purchased: true,
    purchased_at: '2026-04-11T15:00:00',
    price: 3.15,
    price_per: null,
  }
  const other: ItemRef = {
    ...partner,
    id: 'item-5',
    name: 'Pipas',
    price: 1.1,
  }

  it('preselects the trip line at the same price, so «Asignar» links it', async () => {
    const { onConfirm } = renderTargeted({
      candidateItems: [...targetItems, partner, other],
    })
    fireEvent.click(openRow('MANI DULCE'))
    expect(screen.getByText(/En esta compra/)).toBeInTheDocument()
    expect(
      screen.getByRole('radio', { name: /Cacahuetes garrapiñados/ }),
    ).toBeChecked()
    expect(screen.getByText('3,15 €/UD')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toHaveLength(0)
    expect(patches.some((p) => p.item_id === 'item-4')).toBe(true)
  })

  it('does not guess the only unpaired line when the price says nothing', () => {
    for (const price of [null, 2]) {
      const { unmount } = render(
        <ReceiptScanSheet
          result={makeResult()}
          candidateItems={[...targetItems, { ...partner, price }]}
          store="Mercadona"
          getToken={() => Promise.resolve('t')}
          showToast={vi.fn()}
          target={target}
          onConfirm={vi.fn(async () => true)}
          onClose={vi.fn()}
          onReReadReceipt={vi.fn()}
        />,
      )
      fireEvent.click(openRow('MANI DULCE'))
      expect(
        screen.getByRole('radio', { name: /Cacahuetes garrapiñados/ }),
      ).not.toBeChecked()
      unmount()
    }
  })

  it('does not guess a line at the same unit price but another quantity', () => {
    renderTargeted({
      candidateItems: [...targetItems, { ...partner, purchased_quantity: '4' }],
    })
    fireEvent.click(openRow('MANI DULCE'))
    expect(
      screen.getByRole('radio', { name: /Cacahuetes garrapiñados/ }),
    ).not.toBeChecked()
  })

  it('notes a quantity correction even when the price repeats', () => {
    renderTargeted({
      candidateItems: [
        targetItems[0],
        targetItems[1],
        { ...targetItems[2], price: 0.95, purchased_quantity: '2' },
      ],
    })
    expect(screen.getByText('era 2 UD')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /YOGUR/ })).toBeChecked()
  })

  it('names the implied quantity when the record holds none', () => {
    renderTargeted({
      candidateItems: [
        targetItems[0],
        { ...targetItems[1], purchased_quantity: null },
        { ...targetItems[2], price: 0.95 },
      ],
    })
    expect(screen.getByText('era 1 UD')).toBeInTheDocument()
    expect(screen.getByText('completa el peso')).toBeInTheDocument()
    expect(screen.queryByText(/era 0,95 €|era 11,40 €/)).not.toBeInTheDocument()
  })

  it('guesses nothing when no single line stands out', () => {
    renderTargeted({
      candidateItems: [
        ...targetItems,
        { ...partner, price: 2 },
        { ...other, price: 1.1 },
      ],
    })
    fireEvent.click(openRow('MANI DULCE'))
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).not.toBeChecked()
    }
    expect(screen.getByPlaceholderText(/Nombre del producto/)).toHaveValue(
      'MANI DULCE',
    )
  })

  it('typing a name still creates a new line when the user insists', async () => {
    const { onConfirm } = renderTargeted({
      candidateItems: [...targetItems, partner],
    })
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.change(screen.getByPlaceholderText(/Nombre del producto/), {
      target: { value: 'Maní dulce' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toEqual([expect.objectContaining({ name: 'Maní dulce' })])
    expect(patches.some((p) => p.item_id === 'item-4')).toBe(false)
  })
})

function withSuggestion(suggested_item_id: string): ReceiptScanResult {
  const result = makeResult()
  return {
    ...result,
    unmatched: [{ ...result.unmatched[0], suggested_item_id }],
  }
}

describe('ReceiptScanSheet — near-match suggestion (JAV-409)', () => {
  it('preselects the item the matcher found close, so «Asignar» links it', async () => {
    const { onConfirm } = renderSheet({ result: withSuggestion('item-4') })
    expect(screen.getByRole('checkbox', { name: /MANI DULCE/ })).toBeChecked()
    fireEvent.click(openRow('MANI DULCE'))
    expect(screen.getByRole('radio', { name: /Maní dulce/ })).toBeChecked()
    expect(screen.getByPlaceholderText(/Nombre del producto/)).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toHaveLength(0)
    expect(patches.some((p) => p.item_id === 'item-4')).toBe(true)
  })

  it('leaves the line unnamed until the user confirms', () => {
    renderSheet({ result: withSuggestion('item-4') })
    expect(saveButton()).toBeDisabled()
  })

  it('guesses nothing when the suggestion is no longer on offer', () => {
    renderSheet({ result: withSuggestion('item-9') })
    fireEvent.click(openRow('MANI DULCE'))
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).not.toBeChecked()
    }
    expect(screen.getByPlaceholderText(/Nombre del producto/)).toHaveValue(
      'MANI DULCE',
    )
  })

  it('guesses nothing when another line already matched the suggestion', () => {
    renderSheet({ result: withSuggestion('item-1') })
    fireEvent.click(openRow('MANI DULCE'))
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).not.toBeChecked()
    }
    expect(screen.getByPlaceholderText(/Nombre del producto/)).toHaveValue(
      'MANI DULCE',
    )
  })

  it('lets the same price and quantity outrank the name in a targeted review', () => {
    const partner: ItemRef = {
      ...candidateItems[3],
      id: 'item-4',
      name: 'Cacahuetes garrapiñados',
      purchased: true,
      purchased_at: '2026-04-11T15:00:00',
      price: 3.15,
    }
    const other: ItemRef = {
      ...partner,
      id: 'item-5',
      name: 'Pipas',
      price: 1.1,
    }
    renderTargeted({
      result: withSuggestion('item-5'),
      candidateItems: [...targetItems, partner, other],
    })
    fireEvent.click(openRow('MANI DULCE'))
    expect(
      screen.getByRole('radio', { name: /Cacahuetes garrapiñados/ }),
    ).toBeChecked()
  })

  it('falls back to the name in a targeted review when no price repeats', () => {
    const other: ItemRef = {
      ...candidateItems[3],
      id: 'item-5',
      name: 'Pipas',
      purchased: true,
      purchased_at: '2026-04-11T15:00:00',
      price: 1.1,
    }
    renderTargeted({
      result: withSuggestion('item-5'),
      candidateItems: [...targetItems, other],
    })
    fireEvent.click(openRow('MANI DULCE'))
    expect(screen.getByRole('radio', { name: /Pipas/ })).toBeChecked()
  })
})

describe('ReceiptScanSheet — resolve sheet (13b)', () => {
  it('opens the resolve sub-view with the raw line as fixed truth', () => {
    renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    expect(screen.getByText('Línea del ticket')).toBeInTheDocument()
    expect(screen.getByText('Revisar ticket')).toBeInTheDocument()
    expect(screen.getByText('1 · 3,15 €')).toBeInTheDocument()
  })

  it('links a line to a pending item via the radio list', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(screen.getByRole('radio', { name: /Maní dulce/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    expect(screen.getAllByText('Maní dulce').length).toBeGreaterThan(0)
    expect(screen.queryByText('Asignar producto')).not.toBeInTheDocument()
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    expect(patches).toHaveLength(4)
    expect(patches.some((p) => p.item_id === 'item-4')).toBe(true)
  })

  it('creates a new item from the smart bar', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    const input = screen.getByPlaceholderText(/Nombre del producto/)
    fireEvent.change(input, { target: { value: 'Cacahuete dulce #Frit' } })
    expect(screen.getByText('Cacahuete dulce')).toBeInTheDocument()
    expect(screen.getByText('Frit')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toHaveLength(1)
    expect(newItems[0]).toMatchObject({
      name: 'Cacahuete dulce',
      brand: 'Frit',
      price: 3.15,
    })
  })

  it('the back galón returns to the list without resolving', () => {
    renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(screen.getByRole('button', { name: /Revisar ticket/ }))
    expect(screen.getByText('Asignar producto')).toBeInTheDocument()
    expect(screen.queryByText('Línea del ticket')).not.toBeInTheDocument()
  })

  it('a dismiss gesture on a half-typed resolve goes back without asking', () => {
    renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.change(screen.getByPlaceholderText(/Nombre del producto/), {
      target: { value: 'Cacahuete dulce' },
    })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(
      screen.queryByRole('dialog', { name: '¿Descartar los cambios?' }),
    ).not.toBeInTheDocument()
    expect(screen.getByText('Asignar producto')).toBeInTheDocument()
    expect(screen.queryByText('Línea del ticket')).not.toBeInTheDocument()
  })

  it('typing fetches catalogue suggestions and a tap prefills the bar', async () => {
    const onFetchSuggestions = vi.fn(async () => [
      { name: 'Cacahuetes fritos', brand: 'El Corte Inglés', stores: [] },
    ])
    renderSheet({ onFetchSuggestions })
    fireEvent.click(openRow('MANI DULCE'))
    expect(onFetchSuggestions).not.toHaveBeenCalled()

    const input = screen.getByPlaceholderText(/Nombre del producto/)
    fireEvent.change(input, { target: { value: 'Cacahu' } })
    const chip = await screen.findByRole('button', {
      name: /Cacahuetes fritos/,
    })
    expect(onFetchSuggestions).toHaveBeenCalledWith('Cacahu')

    fireEvent.click(chip)
    expect(
      screen.getByDisplayValue('Cacahuetes fritos #"El Corte Inglés"'),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Cacahuetes fritos/ }),
    ).not.toBeInTheDocument()
  })

  it('a failed lookup empties the strip and a stale answer never lands', async () => {
    let answerStale: (rows: Suggestion[]) => void = () => {}
    const answers: Array<() => Promise<Suggestion[]>> = [
      async () => [{ name: 'Cacahuetes fritos', brand: null, stores: [] }],
      async () => Promise.reject(new Error('offline')),
      () =>
        new Promise((resolve) => {
          answerStale = resolve
        }),
      async () => [],
    ]
    const onFetchSuggestions = vi.fn(() => answers.shift()!())
    renderSheet({ onFetchSuggestions })
    fireEvent.click(openRow('MANI DULCE'))
    const input = screen.getByPlaceholderText(/Nombre del producto/)

    fireEvent.change(input, { target: { value: 'Cacahu' } })
    await screen.findByRole('button', { name: /Cacahuetes fritos/ })

    fireEvent.change(input, { target: { value: 'Cacahue' } })
    await waitFor(() => expect(onFetchSuggestions).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /Cacahuetes fritos/ }),
      ).not.toBeInTheDocument(),
    )

    fireEvent.change(input, { target: { value: 'Cacahuet' } })
    await waitFor(() => expect(onFetchSuggestions).toHaveBeenCalledTimes(3))
    fireEvent.change(input, { target: { value: 'Cacahuete' } })
    await waitFor(() => expect(onFetchSuggestions).toHaveBeenCalledTimes(4))
    answerStale([{ name: 'Cacahuetes fritos', brand: null, stores: [] }])
    await new Promise((r) => setTimeout(r, 0))
    expect(
      screen.queryByRole('button', { name: /Cacahuetes fritos/ }),
    ).not.toBeInTheDocument()
  })

  it('typing filters the link list in place and a filtered item still links', () => {
    renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    expect(
      screen.getByRole('radio', { name: /Maní dulce/ }),
    ).toBeInTheDocument()

    const input = screen.getByPlaceholderText(/Nombre del producto/)
    fireEvent.change(input, { target: { value: 'chocolate' } })
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()

    fireEvent.change(input, { target: { value: 'mani' } })
    fireEvent.click(screen.getByRole('radio', { name: /Maní dulce/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    expect(screen.getAllByText('Maní dulce').length).toBeGreaterThan(0)
  })

  it('opens the barcode scanner inside the sheet dialog and fills the create bar', () => {
    renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )

    const dialog = screen.getByRole('dialog')
    const scanner = screen.getByTestId('barcode-scanner')
    expect(dialog).toContainElement(scanner)

    fireEvent.click(screen.getByRole('button', { name: 'leer código' }))
    expect(screen.queryByTestId('barcode-scanner')).not.toBeInTheDocument()
    expect(screen.getByText('Línea del ticket')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Cacahuetes #Frit')).toBeInTheDocument()
  })

  it('keeps the scanned code when the brand is retyped', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'leer código' }))
    fireEvent.change(screen.getByPlaceholderText(/Nombre del producto/), {
      target: { value: 'Cacahuetes #Otra' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toEqual([
      expect.objectContaining({ brand: 'Otra', ean: '8410000000123' }),
    ])
  })

  it('asks for a name when the scanned product has none', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'leer código sin nombre' }),
    )
    expect(screen.getByText('8410000000456')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Asignar' })).toBeDisabled()
    expect(screen.getByPlaceholderText(/Nombre del producto/)).toHaveValue(
      ' #Frit',
    )

    fireEvent.change(screen.getByPlaceholderText(/Nombre del producto/), {
      target: { value: 'Cacahuetes #Frit' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toEqual([
      expect.objectContaining({
        name: 'Cacahuetes',
        brand: 'Frit',
        ean: '8410000000456',
      }),
    ])
  })

  it('keeps the scanned code when a suggestion is picked', async () => {
    const onFetchSuggestions = vi.fn(async () => [
      { name: 'Cacahuetes', brand: 'Otra', stores: [] },
    ])
    const { onConfirm } = renderSheet({ onFetchSuggestions })
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'leer código' }))
    fireEvent.change(screen.getByPlaceholderText(/Nombre del producto/), {
      target: { value: 'Cacahuetes #Ot' },
    })
    fireEvent.click(
      await screen.findByRole('button', { name: /Cacahuetes.*Otra/ }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toEqual([
      expect.objectContaining({ brand: 'Otra', ean: '8410000000123' }),
    ])
  })

  it('shows the scanned code under the name field', () => {
    renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    expect(screen.queryByRole('button', { name: 'Quitar código' })).toBeNull()
    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'leer código' }))
    expect(screen.getByText('8410000000123')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Quitar código' }),
    ).toBeInTheDocument()
  })

  it('saves no code once the scanned one is removed', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'leer código' }))
    fireEvent.click(screen.getByRole('button', { name: 'Quitar código' }))
    expect(screen.queryByText('8410000000123')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toEqual([expect.objectContaining({ ean: null })])
  })

  it('hides the scanned code when a code is typed in the name', () => {
    renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'leer código' }))
    fireEvent.change(screen.getByPlaceholderText(/Nombre del producto/), {
      target: { value: 'Cacahuetes |8410000000999' },
    })
    expect(screen.queryByRole('button', { name: 'Quitar código' })).toBeNull()
  })

  it('shows the code of a created line when it is opened again', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'leer código' }))
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(openRow('MANI DULCE'))
    expect(screen.getByText('8410000000123')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar código' }))
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toEqual([expect.objectContaining({ ean: null })])
  })

  it('hides the scanned code while a pending item is picked', () => {
    renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'leer código' }))
    fireEvent.click(screen.getAllByRole('radio')[0])
    expect(screen.queryByText('8410000000123')).toBeNull()
  })

  it('saves no code when a suggestion is picked without a scan', async () => {
    const onFetchSuggestions = vi.fn(async () => [
      { name: 'Cacahuetes', brand: 'Otra', stores: [] },
    ])
    const { onConfirm } = renderSheet({ onFetchSuggestions })
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.change(screen.getByPlaceholderText(/Nombre del producto/), {
      target: { value: 'Cacahuetes #Ot' },
    })
    fireEvent.click(
      await screen.findByRole('button', { name: /Cacahuetes.*Otra/ }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toEqual([
      expect.objectContaining({ brand: 'Otra', ean: null }),
    ])
  })

  it('Escape closes the barcode scanner without leaving the resolve step', () => {
    renderSheet()
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    expect(screen.getByTestId('barcode-scanner')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('barcode-scanner')).not.toBeInTheDocument()
    expect(screen.getByText('Línea del ticket')).toBeInTheDocument()
  })

  it('toasts and closes the barcode scanner when a code is not found or fails', () => {
    const showToast = vi.fn()
    renderSheet({ showToast })
    fireEvent.click(openRow('MANI DULCE'))

    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'no encontrado' }))
    expect(screen.queryByTestId('barcode-scanner')).not.toBeInTheDocument()
    expect(showToast).toHaveBeenCalledWith('Producto no encontrado')

    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'error escáner' }))
    expect(screen.queryByTestId('barcode-scanner')).not.toBeInTheDocument()
    expect(showToast).toHaveBeenCalledWith('Error al buscar el producto')
  })
})

describe('ReceiptScanSheet — discount lines (JAV-184)', () => {
  const withPromo = () =>
    makeResult({
      receipt_total: 8.25,
      unmatched: [
        ...makeResult().unmatched,
        {
          receipt_name: 'PROMOCION',
          price_type: 'UNIT',
          unit_price: -1.2,
          quantity: null,
          line_total: -1.2,
          pack: null,
          suggested_item_id: null,
        },
      ],
    })

  it('renders the promo locked: unchecked, disabled, no door to resolve', () => {
    renderSheet({ result: withPromo() })
    const check = screen.getByRole('checkbox', { name: /PROMOCION/ })
    expect(check).not.toBeChecked()
    expect(check).toBeDisabled()
    expect(screen.getByText('descuento · no se guarda')).toBeInTheDocument()
    expect(openRow('PROMOCION')).toBeDisabled()
  })

  it('keeps the promo in the cuadre sum, so the paper still squares', () => {
    renderSheet({ result: withPromo() })
    expect(screen.getByText('Total')).toBeInTheDocument()
  })

  it('select-all skips the promo and the payload never carries it', async () => {
    const { onConfirm } = renderSheet({ result: withPromo() })
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Deseleccionar todo' }),
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar todo' }))
    expect(
      screen.getByRole('checkbox', { name: /PROMOCION/ }),
    ).not.toBeChecked()
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches, , newItems] = onConfirm.mock.calls[0]
    expect(patches).toHaveLength(3)
    expect(newItems).toHaveLength(0)
  })
})

describe('ReceiptScanSheet — price correction (JAV-185)', () => {
  it('a corrected line total flows into the row, the sums, and the payload', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('YOGUR NATURAL'))
    const input = screen.getByLabelText('Precio')
    expect(input).toHaveValue('0,95')
    fireEvent.change(input, { target: { value: '0,60' } })
    fireEvent.blur(input)
    fireEvent.click(screen.getByRole('button', { name: /Revisar ticket/ }))

    expect(screen.getByText('1,80 €')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    const yogur = patches.find((p) => p.item_id === 'item-3')
    expect(yogur?.price).toBeCloseTo(0.6)
  })

  it("an uncorrected line keeps the parse's own unit price", async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    expect(patches.find((p) => p.item_id === 'item-2')?.price).toBe(11.4)
  })
})

describe('ReceiptScanSheet — quantity correction', () => {
  function setQuantity(raw: string, text: string) {
    fireEvent.click(openRow(raw))
    const qty = screen.getByLabelText('Cantidad y precio')
    fireEvent.change(qty, { target: { value: text } })
    fireEvent.blur(qty)
    fireEvent.click(
      screen.getByRole('button', { name: /Revisar ticket|Añadir ticket/ }),
    )
  }

  it('saves the corrected quantity', async () => {
    const { onConfirm } = renderSheet()
    setQuantity('BEBIDA ALMENDRAS', '346 g')
    expect(screen.getByText('346 g')).toBeInTheDocument()
    expect(screen.getByText('1,15 €')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    const bebida = patches.find((p) => p.item_id === 'item-1')
    expect(bebida).toMatchObject({ quantity: '346 g', price_per: 'KILOGRAM' })
    expect(bebida?.price).toBeCloseTo(1.15 / 0.346)
  })

  it('saves a typed price as typed', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('BEBIDA ALMENDRAS'))
    const qty = screen.getByLabelText('Cantidad y precio')
    fireEvent.change(qty, { target: { value: '346 g' } })
    fireEvent.blur(qty)
    const price = screen.getByLabelText('Precio')
    fireEvent.change(price, { target: { value: '3,30' } })
    fireEvent.blur(price)
    fireEvent.click(
      screen.getByRole('button', { name: /Revisar ticket|Añadir ticket/ }),
    )

    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    const bebida = patches.find((p) => p.item_id === 'item-1')
    expect(bebida?.price).toBe(3.3)
  })

  it('targeted: a quantity change reads the old price', () => {
    renderTargeted({
      candidateItems: [
        { ...targetItems[0], price: 1.15, purchased_quantity: '1' },
        targetItems[1],
        targetItems[2],
      ],
    })
    setQuantity('BEBIDA ALMENDRAS', '2')
    const box = screen.getByRole('checkbox', { name: /BEBIDA ALMENDRAS/ })
    if (!(box as HTMLInputElement).checked) fireEvent.click(box)
    expect(screen.getByText('era 1,15 €/UD')).toBeInTheDocument()
  })
})

describe('ReceiptScanSheet — weighed label', () => {
  const LABEL: LabelRead = {
    format: 'mercadona-24',
    article: '01234',
    reduced: false,
    weight_g: 346,
    price_per_kg_cents: 332,
    total_cents: 115,
    chain: 'Mercadona',
  }
  const chip = (raw: string) =>
    screen.queryByRole('button', { name: `Escanear la etiqueta de «${raw}»` })

  afterEach(() => {
    reportRequestOutcome(true)
  })

  it('offers «Peso» on one-unit lines with no EAN, not on weighed or counted ones', () => {
    renderSheet()
    expect(chip('BEBIDA ALMENDRAS 0%')).toBeInTheDocument()
    expect(chip('MANI DULCE')).toBeInTheDocument()
    expect(chip('BACON LONCHAS')).not.toBeInTheDocument()
    expect(chip('YOGUR NATURAL')).not.toBeInTheDocument()
  })

  it('offers nothing where the labels give no weight', () => {
    renderSheet({
      store: 'Ahorramas',
      result: makeResult({ store: 'Ahorramas' }),
    })
    expect(chip('BEBIDA ALMENDRAS 0%')).not.toBeInTheDocument()
  })

  it('a product with an EAN needs a past weighed purchase', () => {
    renderSheet({
      candidateItems: [
        { ...candidateItems[0], ean: '8480000123456' },
        candidateItems[1],
        { ...candidateItems[2], ean: '8480000654321', bought_by_weight: true },
        candidateItems[3],
      ],
    })
    expect(chip('BEBIDA ALMENDRAS 0%')).not.toBeInTheDocument()
    expect(chip('YOGUR NATURAL')).toBeInTheDocument()
  })

  it('a used label gives the line its weight and €/kg, and keeps the paper amount', async () => {
    vi.mocked(getLabel).mockResolvedValue(LABEL)
    const { onConfirm } = renderSheet()
    fireEvent.click(chip('BEBIDA ALMENDRAS 0%')!)
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Usar en esta línea' }),
    )
    expect(screen.getByText('0,346 kg')).toBeInTheDocument()
    expect(screen.getByText('1,15 €')).toBeInTheDocument()
    expect(chip('BEBIDA ALMENDRAS 0%')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    expect(patches.find((p) => p.item_id === 'item-1')).toMatchObject({
      quantity: '0,346 kg',
      price: 3.32,
      price_per: 'KILOGRAM',
      article: '01234',
    })
    expect(patches.find((p) => p.item_id === 'item-2')?.article).toBeNull()
    expect(patches.find((p) => p.item_id === 'item-1')).toMatchObject({
      reduced: false,
      price_before: null,
    })
    expect(patches.find((p) => p.item_id === 'item-2')).not.toHaveProperty(
      'reduced',
    )
  })

  it('a reduced label marks the patch and sends the old €/kg', async () => {
    vi.mocked(getLabel).mockResolvedValue({ ...LABEL, reduced: true })
    const { onConfirm } = renderSheet()
    fireEvent.click(chip('BEBIDA ALMENDRAS 0%')!)
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    fireEvent.change(await screen.findByLabelText('Precio anterior'), {
      target: { value: '1,50' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Usar en esta línea' }))

    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    const patch = patches.find((p) => p.item_id === 'item-1')!
    expect(patch.reduced).toBe(true)
    expect(patch.price_before).toBeCloseTo(1.5 / 0.346, 6)
  })

  it('a label used despite a mismatch keeps the paper amount', async () => {
    vi.mocked(getLabel).mockResolvedValue({
      ...LABEL,
      weight_g: 400,
      total_cents: 133,
    })
    const { onConfirm } = renderSheet()
    fireEvent.click(chip('BEBIDA ALMENDRAS 0%')!)
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Usarla de todas formas' }),
    )
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    const patch = patches.find((p) => p.item_id === 'item-1')!
    expect(patch).toMatchObject({
      quantity: '0,4 kg',
      price_per: 'KILOGRAM',
      article: '01234',
    })
    expect(0.4 * patch.price!).toBeCloseTo(1.15, 2)
  })

  it('a label that matches a corrected total keeps that total', async () => {
    vi.mocked(getLabel).mockResolvedValue({
      ...LABEL,
      price_per_kg_cents: 578,
      total_cents: 200,
    })
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('BEBIDA ALMENDRAS'))
    const input = screen.getByLabelText('Precio')
    fireEvent.change(input, { target: { value: '2,00' } })
    fireEvent.blur(input)
    fireEvent.click(screen.getByRole('button', { name: 'Escanear etiqueta' }))
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Usar en esta línea' }),
    )
    fireEvent.click(screen.getByRole('button', { name: /Revisar ticket/ }))
    expect(screen.getByText('2,00 €')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    const patch = patches.find((p) => p.item_id === 'item-1')!
    expect(patch.quantity).toBe('0,346 kg')
    expect(0.346 * patch.price!).toBeCloseTo(2, 2)
  })

  it('a created line carries the label too', async () => {
    vi.mocked(getLabel).mockResolvedValue({ ...LABEL, total_cents: 315 })
    const { onConfirm } = renderSheet()
    fireEvent.click(chip('MANI DULCE')!)
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Usar en esta línea' }),
    )
    fireEvent.click(openRow('MANI DULCE'))
    fireEvent.change(screen.getByPlaceholderText(/Nombre del producto/), {
      target: { value: 'Maní dulce' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [, , newItems] = onConfirm.mock.calls[0]
    expect(newItems[0]).toMatchObject({ name: 'Maní dulce', article: '01234' })
  })

  it('the same label on a second line warns', async () => {
    vi.mocked(getLabel).mockResolvedValue(LABEL)
    renderSheet()
    fireEvent.click(chip('BEBIDA ALMENDRAS 0%')!)
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Usar en esta línea' }),
    )
    fireEvent.click(chip('MANI DULCE')!)
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    expect(
      await screen.findByText(
        /Esta etiqueta ya está en otra línea de Bebida de almendra 0% azúcares\./,
      ),
    ).toBeInTheDocument()
  })

  it('an unchecked line does not count as the label’s other line', async () => {
    vi.mocked(getLabel).mockResolvedValue(LABEL)
    renderSheet()
    fireEvent.click(chip('BEBIDA ALMENDRAS 0%')!)
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Usar en esta línea' }),
    )
    fireEvent.click(screen.getByRole('checkbox', { name: /BEBIDA ALMENDRAS/ }))
    fireEvent.click(chip('MANI DULCE')!)
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    await screen.findByRole('button', { name: /Usar/ })
    expect(screen.queryByText(/ya está en otra línea/)).not.toBeInTheDocument()
  })

  it('the line detail always offers the scan, and «Escribir a mano» returns there', async () => {
    vi.mocked(getLabel).mockResolvedValue(null)
    renderSheet()
    fireEvent.click(openRow('YOGUR NATURAL'))
    fireEvent.click(screen.getByRole('button', { name: 'Escanear etiqueta' }))
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    fireEvent.click(
      await screen.findByRole('button', { name: 'Escribir a mano' }),
    )
    expect(screen.getByLabelText('Cantidad y precio')).toBeInTheDocument()
    expect(screen.getByText('YOGUR NATURAL')).toBeInTheDocument()
  })

  it('closing the camera goes back to where the scan began', () => {
    renderSheet()
    fireEvent.click(chip('BEBIDA ALMENDRAS 0%')!)
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar escáner' }))
    expect(saveButton()).toBeInTheDocument()
  })

  it('offline, the chip refuses with the offline toast', () => {
    const { showToast } = renderSheet()
    reportRequestOutcome(false)
    fireEvent.click(chip('BEBIDA ALMENDRAS 0%')!)
    expect(showToast).toHaveBeenCalledWith('Sin conexión')
    expect(
      screen.queryByRole('button', { name: 'leer etiqueta' }),
    ).not.toBeInTheDocument()
  })
})

describe('ReceiptScanSheet — pack format (13b)', () => {
  function back() {
    fireEvent.click(
      screen.getByRole('button', { name: /Revisar ticket|Añadir ticket/ }),
    )
  }

  async function savedBebida(
    onConfirm: ReturnType<typeof renderSheet>['onConfirm'],
  ) {
    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    return patches.find((p) => p.item_id === 'item-1')
  }

  it('sends a format typed in the line detail', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('BEBIDA ALMENDRAS'))
    fireEvent.click(screen.getByRole('button', { name: /Añadir formato/ }))
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Peso de cada unidad' }),
      { target: { value: '1 L' } },
    )
    back()

    expect(await savedBebida(onConfirm)).toMatchObject({
      pack: { count: 1, content: 1, unit: 'l' },
    })
  })

  it('sends no format when none was typed, so the item keeps its own', async () => {
    const { onConfirm } = renderSheet()
    expect(await savedBebida(onConfirm)).not.toHaveProperty('pack')
  })

  describe('a format the receipt line prints', () => {
    const ONE_LITRE = { count: 1, content: 1, unit: 'l' as const }
    const printed = () => {
      const result = makeResult()
      result.matched[0] = { ...result.matched[0], pack: ONE_LITRE }
      return result
    }

    it('goes back as the read format, never as a typed one', async () => {
      const { onConfirm } = renderSheet({ result: printed() })
      const bebida = await savedBebida(onConfirm)
      expect(bebida).toMatchObject({ read_pack: ONE_LITRE })
      expect(bebida).not.toHaveProperty('pack')
    })

    it('shows in the line detail when the item has none', () => {
      renderSheet({ result: printed() })
      fireEvent.click(openRow('BEBIDA ALMENDRAS'))
      expect(
        screen.getByRole('textbox', { name: 'Peso de cada unidad' }),
      ).toHaveValue('1 L')
    })

    it('stays cleared when cleared on a line being created', async () => {
      const { onConfirm } = renderSheet({ result: printed() })
      fireEvent.click(openRow('BEBIDA ALMENDRAS'))
      fireEvent.change(screen.getByPlaceholderText(/Nombre del producto/), {
        target: { value: 'Bebida de avena' },
      })
      fireEvent.change(
        screen.getByRole('textbox', { name: 'Peso de cada unidad' }),
        { target: { value: '' } },
      )
      fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))
      fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
      fireEvent.click(saveButton())
      await waitFor(() => expect(onConfirm).toHaveBeenCalled())
      const [, , newItems] = onConfirm.mock.calls[0]
      expect(newItems).toEqual([
        expect.objectContaining({ pack: null, read_pack: null }),
      ])
    })

    it('is not sent for a weighed line, which shows no format block', async () => {
      const result = makeResult()
      result.matched[1] = { ...result.matched[1], pack: ONE_LITRE }
      const { onConfirm } = renderSheet({ result })
      fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
      fireEvent.click(saveButton())
      await waitFor(() => expect(onConfirm).toHaveBeenCalled())
      const [patches] = onConfirm.mock.calls[0]
      expect(patches.find((p) => p.item_id === 'item-2')).toMatchObject({
        read_pack: null,
      })
    })
  })
})

describe('ReceiptScanSheet — a format follows its item', () => {
  it('drops a format typed for one item when the line is linked to another', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('BEBIDA ALMENDRAS'))
    fireEvent.click(screen.getByRole('button', { name: /Añadir formato/ }))
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Peso de cada unidad' }),
      { target: { value: '1 L' } },
    )
    fireEvent.click(screen.getByRole('radio', { name: /Maní dulce/ }))
    expect(
      screen.queryByRole('textbox', { name: 'Peso de cada unidad' }),
    ).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))

    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches] = onConfirm.mock.calls[0]
    const mani = patches.find((p) => p.item_id === 'item-4')
    expect(mani).toBeDefined()
    expect(mani).not.toHaveProperty('pack')
  })

  it('gives a format typed under the create bar to the item it creates', async () => {
    const { onConfirm } = renderSheet()
    fireEvent.click(openRow('BEBIDA ALMENDRAS'))
    fireEvent.change(screen.getByPlaceholderText(/Nombre del producto/), {
      target: { value: 'Bebida de avena' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Añadir formato/ }))
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Peso de cada unidad' }),
      { target: { value: '1 L' } },
    )
    fireEvent.click(screen.getByRole('button', { name: 'Asignar' }))

    fireEvent.click(screen.getByRole('checkbox', { name: /MANI DULCE/ }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(onConfirm).toHaveBeenCalled())
    const [patches, , newItems] = onConfirm.mock.calls[0]
    expect(newItems).toEqual([
      expect.objectContaining({
        name: 'Bebida de avena',
        pack: { count: 1, content: 1, unit: 'l' },
      }),
    ])
    expect(patches.find((p) => p.item_id === 'item-1')).toBeUndefined()
  })
})

describe('ReceiptScanSheet — unsaved review', () => {
  it('asks before a dismiss throws the review away', () => {
    const { onClose } = renderSheet()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    expect(
      screen.getByRole('dialog', { name: '¿Descartar los cambios?' }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }))
    expect(saveButton()).toBeInTheDocument()
  })
})

describe('ReceiptScanSheet — label scan step fades', () => {
  it('fades every label scan phase swap', async () => {
    const label: LabelRead = {
      format: 'mercadona-24',
      article: '01234',
      reduced: false,
      weight_g: 346,
      price_per_kg_cents: 882,
      total_cents: 305,
      chain: 'Mercadona',
    }
    let resolveLabel!: (value: LabelRead | null) => void
    vi.mocked(getLabel).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveLabel = resolve
        }),
    )
    const animate = vi.spyOn(Element.prototype, 'animate')
    renderSheet({ store: 'Mercadona' })
    expect(animate).not.toHaveBeenCalled()

    fireEvent.click(openRow('BEBIDA ALMENDRAS'))
    expect(animate).toHaveBeenCalled()

    animate.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Escanear etiqueta' }))
    expect(animate).toHaveBeenCalled()

    animate.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
    expect(animate).toHaveBeenCalled()

    animate.mockClear()
    resolveLabel(label)
    expect(await screen.findByText('Revisa la etiqueta')).toBeInTheDocument()
    expect(animate).toHaveBeenCalled()

    animate.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Volver a escanear' }))
    expect(animate).toHaveBeenCalled()
  })
})
