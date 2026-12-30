import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  closePurchase,
  getLabel,
  getPriceHistory,
  getPurchaseItems,
  updateItem,
} from '../lib/api'
import { reportRequestOutcome } from '../lib/connectivity'
import type { LabelRead, ListItem } from '../types'
import { CloseTripSheet } from './CloseTripSheet'
import { ADD_STORE } from './StoreSelect'

vi.mock('../lib/api', () => ({
  closePurchase: vi.fn(),
  getLabel: vi.fn(),
  getPriceHistory: vi.fn(),
  getPurchaseItems: vi.fn(),
  updateItem: vi.fn(),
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
      <button onClick={() => onDetect('230123450034600882003052')}>
        leer etiqueta
      </button>
      <button onClick={onClose}>Cerrar escáner</button>
    </div>
  ),
}))

const LABEL: LabelRead = {
  format: 'mercadona-24',
  article: '01234',
  reduced: false,
  weight_g: 346,
  price_per_kg_cents: 882,
  total_cents: 305,
  chain: 'Mercadona',
}

const showToast = vi.fn()

afterEach(() => {
  reportRequestOutcome(true)
})

const getToken = () => Promise.resolve('t')

function item(over: Partial<ListItem> = {}): ListItem {
  return {
    id: 'i1',
    list_id: 'l1',
    name: 'Leche',
    quantity: '1',
    purchased_quantity: null,
    brand: null,
    stores: ['Mercadona'],
    purchased: true,
    purchased_at: '2026-08-04T09:00:00',
    purchase_has_receipt: false,
    bought_by_weight: false,
    purchase_ends_at: '2099-01-01T00:00:00',
    ean: null,
    price: null,
    price_per: null,
    price_store: null,
    added_by: 'u1',
    created_at: '',
    updated_at: '',
    ...over,
  }
}

beforeEach(() => {
  vi.mocked(getPriceHistory).mockResolvedValue({
    entries: [],
    category: null,
    store_order: [],
  })
  vi.mocked(closePurchase).mockResolvedValue({} as never)
  vi.mocked(getPurchaseItems).mockResolvedValue([])
  vi.mocked(updateItem).mockResolvedValue({} as never)
})

function renderSheet(
  cartItems: ListItem[],
  { onScanReceipt }: { onScanReceipt?: () => void } = {},
) {
  const onDone = vi.fn()
  const onClose = vi.fn()
  render(
    <CloseTripSheet
      listId="l1"
      getToken={getToken}
      cartItems={cartItems}
      displayStore={(s) => s}
      onClose={onClose}
      onDone={onDone}
      showToast={showToast}
      onScanReceipt={onScanReceipt}
    />,
  )
  return { onDone, onClose }
}

test('the scan hand-off shows only when onScanReceipt is wired, and calls it', () => {
  const onScanReceipt = vi.fn()
  renderSheet([item({ id: 'a' })], { onScanReceipt })
  fireEvent.click(
    screen.getByRole('button', { name: /Escanear el ticket en su lugar/ }),
  )
  expect(onScanReceipt).toHaveBeenCalled()
})

test('the scan hand-off is absent when the flag is off (no onScanReceipt)', () => {
  renderSheet([item({ id: 'a' })])
  expect(
    screen.queryByRole('button', { name: /Escanear el ticket en su lugar/ }),
  ).not.toBeInTheDocument()
})

test('renders each line and sums the confirmed total', () => {
  renderSheet([
    item({ id: 'a', name: 'Leche', price: 1.9, quantity: '1' }),
    item({ id: 'b', name: 'Café', price: 3.29, quantity: '1' }),
  ])
  expect(screen.getByText('Leche')).toBeInTheDocument()
  expect(screen.getByText('Café')).toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: /Guardar compra · 5,19\s€/ }),
  ).toBeInTheDocument()
})

test('the help on missing prices shows only while a line has none', () => {
  renderSheet([
    item({ id: 'a', name: 'Leche', price: 1.9 }),
    item({ id: 'b', name: 'Café', price: null }),
  ])
  expect(screen.getByText(/Lo que dejes sin precio/)).toBeInTheDocument()
  cleanup()
  renderSheet([item({ id: 'a', name: 'Leche', price: 1.9 })])
  expect(screen.queryByText(/Lo que dejes sin precio/)).not.toBeInTheDocument()
})

test('a suggestion with no readable weight reads as a missing price', async () => {
  vi.mocked(getPriceHistory).mockResolvedValue({
    category: null,
    store_order: [],
    entries: [
      {
        item_id: 'i1',
        name: 'Ternera',
        brand: null,
        own: true,
        amount: 12.5,
        price_per: 'KILOGRAM',
        store: 'Mercadona',
        purchased_at: '2026-07-01T09:00:00',
        quantity: '1 kg',
        is_sin_precio: false,
        reduced: false,
        price_before: null,
        pack: null,
      },
    ],
  })
  renderSheet([item({ id: 'a', name: 'Ternera', quantity: null })])
  expect(
    await screen.findByText(/Confirmar el precio sugerido/),
  ).toBeInTheDocument()
  expect(screen.getByText(/Lo que dejes sin precio/)).toBeInTheDocument()
  expect(
    screen.queryByText(/Los importes en discontinuo/),
  ).not.toBeInTheDocument()
})

test('the store dropdown defaults to the first offer and selects another', async () => {
  renderSheet([
    item({ id: 'a', stores: ['Mercadona'] }),
    item({ id: 'b', stores: ['Lidl'] }),
  ])
  const select = screen.getByLabelText<HTMLSelectElement>('Tienda')
  expect(select.value).toBe('Mercadona')
  fireEvent.change(select, { target: { value: 'Lidl' } })
  expect(select.value).toBe('Lidl')
  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  expect(vi.mocked(closePurchase).mock.calls.at(-1)![2].store).toBe('Lidl')
})

test('a store-less cart still offers registry stores and «+ otra»', async () => {
  render(
    <CloseTripSheet
      listId="l1"
      getToken={getToken}
      cartItems={[item({ id: 'a', stores: [] })]}
      storeOptions={['Mercadona', 'Lidl']}
      displayStore={(s) => s}
      onClose={vi.fn()}
      onDone={vi.fn()}
      showToast={showToast}
    />,
  )
  expect(screen.getByRole('option', { name: 'Mercadona' })).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Tienda'), {
    target: { value: ADD_STORE },
  })
  fireEvent.change(screen.getByPlaceholderText('Nombre de la tienda'), {
    target: { value: 'Ahorramás' },
  })
  fireEvent.click(screen.getByText('Usar esta tienda'))
  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  const body = vi.mocked(closePurchase).mock.calls.at(-1)![2]
  expect(body.store).toBe('Ahorramás')
})

test('with no store to offer, the save waits and the warning says why', () => {
  renderSheet([item({ id: 'a', stores: [] })])
  expect(screen.getByRole('button', { name: /^Guardar compra/ })).toBeDisabled()
  expect(screen.getByText(/para guardar esta compra/)).toHaveTextContent(
    'Indica la tienda para guardar esta compra',
  )
})

test('a row is named by its content, so its quantity and amount are read', () => {
  renderSheet([item({ id: 'a', name: 'Leche', quantity: '2', price: 1.9 })])
  expect(
    screen.getByRole('button', { name: /^Ajustar Leche\b/ }),
  ).toHaveAccessibleName(/^Ajustar Leche 2 3,80\s€$/)
})

test('taking the last list product out leaves the save waiting, and says why', () => {
  renderSheet([item({ id: 'a', name: 'Leche' })])
  fireEvent.click(screen.getByRole('button', { name: /^Ajustar Leche\b/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Quitar del carro' }))
  expect(screen.getByRole('button', { name: /^Guardar compra/ })).toBeDisabled()
  expect(screen.getByText(/para guardar esta compra/)).toHaveTextContent(
    'Deja al menos un producto del carro para guardar esta compra',
  )
})

test('«Guardar compra» closes with the store, date and per-line fields', async () => {
  const { onDone } = renderSheet([
    item({
      id: 'a',
      name: 'Leche',
      price: 1.9,
      quantity: '2',
      brand: 'Hacendado',
    }),
  ])
  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  const body = vi.mocked(closePurchase).mock.calls[0][2]
  expect(body.store).toBe('Mercadona')
  expect(body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  expect(body.lines[0]).toMatchObject({
    item_id: 'a',
    price: 1.9,
    quantity: '2',
    name: 'Leche',
    brand: 'Hacendado',
  })
  expect(body.lines[0]).not.toHaveProperty('pack')
  await waitFor(() => expect(onDone).toHaveBeenCalled())
})

test('a proto close defaults its date to the day it covered, not today', async () => {
  vi.mocked(getPurchaseItems).mockResolvedValue([
    item({ id: 'a', name: 'Leche', price: 1.9, stores: ['Lidl'] }),
  ])
  render(
    <CloseTripSheet
      listId="l1"
      getToken={getToken}
      purchaseId="p1"
      initialDate="2026-07-30"
      storeOptions={['Lidl']}
      displayStore={(s) => s}
      onClose={vi.fn()}
      onDone={vi.fn()}
      showToast={showToast}
    />,
  )
  await waitFor(() => expect(screen.getByText('Leche')).toBeInTheDocument())
  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  const body = vi.mocked(closePurchase).mock.calls.at(-1)![2]
  expect(body.date).toBe('2026-07-30')
  expect(body.purchase_id).toBe('p1')
})

test('«Confirmar los precios sugeridos» applies the inherited price, and a dismiss asks before dropping it', async () => {
  vi.mocked(getPriceHistory).mockResolvedValue({
    category: null,
    store_order: [],
    entries: [
      {
        item_id: 'i1',
        name: 'Leche',
        brand: null,
        own: true,
        amount: 2.5,
        price_per: null,
        store: 'Mercadona',
        purchased_at: '2026-07-01T09:00:00',
        quantity: '1',
        is_sin_precio: false,
        reduced: false,
        price_before: null,
        pack: null,
      },
    ],
  })
  renderSheet([item({ id: 'a', name: 'Leche', price: null, quantity: '1' })])

  await waitFor(() =>
    expect(
      screen.getByText(/Confirmar el precio sugerido/),
    ).toBeInTheDocument(),
  )
  expect(screen.getByText('(precio sugerido)')).toBeInTheDocument()
  expect(screen.getByText(/Los importes en discontinuo/)).toBeInTheDocument()
  expect(screen.queryByText(/Lo que dejes sin precio/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByText(/Confirmar el precio sugerido/))
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: /Guardar compra · 2,50\s€/ }),
    ).toBeInTheDocument(),
  )
  expect(screen.queryByText('(precio sugerido)')).not.toBeInTheDocument()
  expect(
    screen.queryByText(/Los importes en discontinuo/),
  ).not.toBeInTheDocument()

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(
    screen.getByRole('dialog', { name: '¿Descartar los cambios?' }),
  ).toBeInTheDocument()
})

test('tapping a row opens the adjust-product editor (10d)', () => {
  renderSheet([item({ id: 'a', name: 'Leche' })])
  fireEvent.click(screen.getByRole('button', { name: /^Ajustar Leche\b/ }))
  expect(screen.getByText('Producto')).toBeInTheDocument()
})

test('the adjust editor says «Sacado del nombre» only when the whole format came from the name', () => {
  const pack = {
    count: 1,
    content: 1.5,
    unit: 'l' as const,
    container: 'botella',
  }
  renderSheet([
    item({
      id: 'a',
      name: 'Leche',
      pack,
      pack_source: 'name',
      pack_container_source: 'name',
    }),
    item({
      id: 'b',
      name: 'Agua',
      pack,
      pack_source: 'manual',
      pack_container_source: 'name',
    }),
  ])
  fireEvent.click(screen.getByRole('button', { name: /^Ajustar Leche\b/ }))
  expect(screen.getByText(/Sacado del nombre del producto/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  fireEvent.click(screen.getByRole('button', { name: /^Ajustar Agua\b/ }))
  expect(
    screen.queryByText(/Sacado del nombre del producto/),
  ).not.toBeInTheDocument()
})

const chip = (name: string) =>
  screen.queryByRole('button', { name: `Escanear la etiqueta de «${name}»` })

async function scanAndUse() {
  fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
  fireEvent.click(
    await screen.findByRole('button', { name: 'Usar en esta línea' }),
  )
}

test('«Peso» shows on one-unit lines with no EAN, at a store whose labels weigh', () => {
  renderSheet([
    item({ id: 'a', name: 'Contramuslo', quantity: '1' }),
    item({ id: 'b', name: 'Leche', quantity: '6' }),
    item({ id: 'c', name: 'Aceite', quantity: '1', ean: '8480000123456' }),
    item({
      id: 'd',
      name: 'Pechuga',
      quantity: '1',
      ean: '8480000654321',
      bought_by_weight: true,
    }),
  ])
  expect(chip('Contramuslo')).toBeInTheDocument()
  expect(chip('Leche')).not.toBeInTheDocument()
  expect(chip('Aceite')).not.toBeInTheDocument()
  expect(chip('Pechuga')).toBeInTheDocument()
})

test('a scanned label sets the line: weight, €/kg and amount', async () => {
  vi.mocked(getLabel).mockResolvedValue(LABEL)
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '1' })])
  fireEvent.click(chip('Contramuslo')!)
  await scanAndUse()
  expect(screen.getByText('0,346 kg')).toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: /Guardar compra · 3,05\s€/ }),
  ).toBeInTheDocument()
  expect(screen.getByText('8,82 €/kg · de la etiqueta')).toBeInTheDocument()
  expect(chip('Contramuslo')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  const body = vi.mocked(closePurchase).mock.calls.at(-1)![2]
  expect(body.lines[0]).toMatchObject({
    item_id: 'a',
    quantity: '0,346 kg',
    price: 8.82,
    price_per: 'KILOGRAM',
    article: '01234',
  })
})

test('a reduced label closes the line as reduced, with the old price typed', async () => {
  vi.mocked(getLabel).mockResolvedValue({ ...LABEL, reduced: true })
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '1' })])
  fireEvent.click(chip('Contramuslo')!)
  fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
  fireEvent.change(await screen.findByLabelText('Precio anterior'), {
    target: { value: '4,36' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Usar en esta línea' }))

  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  const line = vi.mocked(closePurchase).mock.calls.at(-1)![2].lines[0]
  expect(line.price).toBe(8.82)
  expect(line.reduced).toBe(true)
  expect(line.price_before).toBeCloseTo(4.36 / 0.346, 6)
})

test('a line with no reduced label closes as not reduced', async () => {
  vi.mocked(getLabel).mockResolvedValue(LABEL)
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '1' })])
  fireEvent.click(chip('Contramuslo')!)
  await scanAndUse()
  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  expect(vi.mocked(closePurchase).mock.calls.at(-1)![2].lines[0]).toMatchObject(
    { reduced: false, price_before: null },
  )
})

test('a reduced price is never suggested again', async () => {
  vi.mocked(getPriceHistory).mockResolvedValue({
    category: null,
    store_order: [],
    entries: [
      {
        item_id: 'i1',
        name: 'Leche',
        brand: null,
        own: true,
        amount: 1.9,
        price_per: null,
        store: 'Mercadona',
        purchased_at: '2026-07-08T09:00:00',
        quantity: '1',
        is_sin_precio: false,
        reduced: true,
        price_before: null,
        pack: null,
      },
      {
        item_id: 'i1',
        name: 'Leche',
        brand: null,
        own: true,
        amount: 2.5,
        price_per: null,
        store: 'Mercadona',
        purchased_at: '2026-07-01T09:00:00',
        quantity: '1',
        is_sin_precio: false,
        reduced: false,
        price_before: null,
        pack: null,
      },
    ],
  })
  renderSheet([item({ id: 'a', name: 'Leche', price: null, quantity: '1' })])
  await waitFor(() =>
    expect(
      screen.getByText(/Confirmar el precio sugerido/),
    ).toBeInTheDocument(),
  )
  fireEvent.click(screen.getByText(/Confirmar el precio sugerido/))
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: /Guardar compra · 2,50\s€/ }),
    ).toBeInTheDocument(),
  )
})

test('the label is decoded against the selected store', async () => {
  vi.mocked(getLabel).mockResolvedValue(LABEL)
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '1' })])
  fireEvent.click(chip('Contramuslo')!)
  fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
  await waitFor(() =>
    expect(getLabel).toHaveBeenCalledWith(
      getToken,
      '230123450034600882003052',
      'Mercadona',
    ),
  )
})

test('another store hides the chip, and a scanned line keeps its label', async () => {
  vi.mocked(getLabel).mockResolvedValue(LABEL)
  renderSheet([
    item({
      id: 'a',
      name: 'Contramuslo',
      quantity: '1',
      stores: ['Mercadona'],
    }),
    item({ id: 'b', name: 'Pan', quantity: '1', stores: ['Ahorramas'] }),
  ])
  fireEvent.click(chip('Contramuslo')!)
  await scanAndUse()
  expect(chip('Pan')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Tienda'), {
    target: { value: 'Ahorramas' },
  })
  expect(chip('Pan')).not.toBeInTheDocument()
  expect(screen.getByText('0,346 kg')).toBeInTheDocument()
})

test('the same label on a second line warns', async () => {
  vi.mocked(getLabel).mockResolvedValue(LABEL)
  renderSheet([
    item({ id: 'a', name: 'Contramuslo', quantity: '1' }),
    item({ id: 'b', name: 'Pechuga', quantity: '1' }),
  ])
  fireEvent.click(chip('Contramuslo')!)
  await scanAndUse()
  fireEvent.click(chip('Pechuga')!)
  fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
  expect(
    await screen.findByText(
      /Esta etiqueta ya está en otra línea de Contramuslo\./,
    ),
  ).toBeInTheDocument()
})

test('the 10d editor scans too, and keeps what was typed', async () => {
  vi.mocked(getLabel).mockResolvedValue(LABEL)
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '2' })])
  fireEvent.click(
    screen.getByRole('button', { name: /^Ajustar Contramuslo\b/ }),
  )
  fireEvent.change(screen.getByPlaceholderText('Nombre del producto'), {
    target: { value: 'Contramuslo deshuesado' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Escanear etiqueta' }))
  await scanAndUse()
  expect(screen.getByDisplayValue('Contramuslo deshuesado')).toBeInTheDocument()
  expect(screen.getByDisplayValue('0,346 kg')).toBeInTheDocument()
  expect(screen.getByDisplayValue('8,82')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  const body = vi.mocked(closePurchase).mock.calls.at(-1)![2]
  expect(body.lines[0]).toMatchObject({
    name: 'Contramuslo deshuesado',
    article: '01234',
  })
})

test('a blank «Añadir producto» that scans and goes back adds no line', async () => {
  vi.mocked(getLabel).mockResolvedValue(LABEL)
  renderSheet([item({ id: 'a', name: 'Leche', quantity: '6' })])
  fireEvent.click(screen.getByText('Añadir producto'))
  fireEvent.click(screen.getByRole('button', { name: 'Escanear etiqueta' }))
  await scanAndUse()
  expect(screen.getByRole('button', { name: 'Descartar' })).toBeInTheDocument()
  expect(screen.getByDisplayValue('0,346 kg')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Cerrar compra/ }))

  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  const body = vi.mocked(closePurchase).mock.calls.at(-1)![2]
  expect(body.new_items).toEqual([])
})

test('a scan cancelled from 10d leaves the line as it was', async () => {
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '2' })])
  fireEvent.click(
    screen.getByRole('button', { name: /^Ajustar Contramuslo\b/ }),
  )
  fireEvent.change(screen.getByPlaceholderText('Nombre del producto'), {
    target: { value: '' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Escanear etiqueta' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar escáner' }))
  expect(screen.getByPlaceholderText('Nombre del producto')).toHaveValue('')
  fireEvent.click(screen.getByRole('button', { name: /Cerrar compra/ }))

  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  const body = vi.mocked(closePurchase).mock.calls.at(-1)![2]
  expect(body.lines[0]).toMatchObject({ item_id: 'a', name: 'Contramuslo' })
})

test('«Escribir a mano» opens the line’s editor', async () => {
  vi.mocked(getLabel).mockResolvedValue(null)
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '1' })])
  fireEvent.click(chip('Contramuslo')!)
  fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
  fireEvent.click(
    await screen.findByRole('button', { name: 'Escribir a mano' }),
  )
  expect(screen.getByDisplayValue('Contramuslo')).toBeInTheDocument()
})

test('offline, the chip refuses with the offline toast', () => {
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '1' })])
  reportRequestOutcome(false)
  fireEvent.click(chip('Contramuslo')!)
  expect(showToast).toHaveBeenCalledWith('Sin conexión')
  expect(
    screen.queryByRole('button', { name: 'leer etiqueta' }),
  ).not.toBeInTheDocument()
})

test('an untouched close dismisses without asking', async () => {
  const { onClose } = renderSheet([item({ id: 'a' })])
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})

test('a close with a confirmed price asks before it is dismissed', () => {
  const { onClose } = renderSheet([
    item({ id: 'a', name: 'Leche', price: null }),
  ])
  fireEvent.change(screen.getByRole('combobox', { name: /tienda/i }), {
    target: { value: 'Mercadona' },
  })
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  expect(
    screen.getByRole('dialog', { name: '¿Descartar los cambios?' }),
  ).toBeInTheDocument()
})

test('an untouched line editor goes back to the table without asking', () => {
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '2' })])
  fireEvent.click(
    screen.getByRole('button', { name: /^Ajustar Contramuslo\b/ }),
  )
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(
    screen.getByRole('button', { name: /^Guardar compra/ }),
  ).toBeInTheDocument()
})

test('an untouched line editor back from a cancelled label scan goes back without asking', () => {
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '2' })])
  fireEvent.click(
    screen.getByRole('button', { name: /^Ajustar Contramuslo\b/ }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Escanear etiqueta' }))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.getByPlaceholderText('Nombre del producto')).toHaveValue(
    'Contramuslo',
  )

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(
    screen.getByRole('button', { name: /^Guardar compra/ }),
  ).toBeInTheDocument()
})

test('a line editor closed with «Hecho» and no change leaves the close untouched', async () => {
  const { onClose } = renderSheet([
    item({ id: 'a', name: 'Contramuslo', quantity: '2', price: 1.9 }),
  ])
  fireEvent.click(
    screen.getByRole('button', { name: /^Ajustar Contramuslo\b/ }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})

test('«Hecho» with no edits on a €/kg line neither triggers the guard nor alters its price', async () => {
  const { onClose } = renderSheet([
    item({
      id: 'a',
      name: 'Ternera',
      quantity: null,
      price: 2.999,
      price_per: 'KILOGRAM',
    }),
  ])
  fireEvent.click(screen.getByRole('button', { name: /^Ajustar Ternera\b/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))

  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  expect(vi.mocked(closePurchase).mock.calls.at(-1)![2].lines[0]).toMatchObject(
    { price: 2.999, price_per: 'KILOGRAM', quantity: null },
  )

  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})

test('a line editor back from a label scan still asks before it is dismissed', async () => {
  vi.mocked(getLabel).mockResolvedValue(LABEL)
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '2' })])
  fireEvent.click(
    screen.getByRole('button', { name: /^Ajustar Contramuslo\b/ }),
  )
  fireEvent.change(screen.getByPlaceholderText('Nombre del producto'), {
    target: { value: 'Contramuslo deshuesado' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Escanear etiqueta' }))
  await scanAndUse()
  expect(screen.getByDisplayValue('Contramuslo deshuesado')).toBeInTheDocument()

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(
    screen.getByRole('dialog', { name: '¿Descartar los cambios?' }),
  ).toBeInTheDocument()
})

test('an edited line editor keeps its edits through a cancelled label scan, and still asks', () => {
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '2' })])
  fireEvent.click(
    screen.getByRole('button', { name: /^Ajustar Contramuslo\b/ }),
  )
  fireEvent.change(screen.getByPlaceholderText('Nombre del producto'), {
    target: { value: 'Contramuslo deshuesado' },
  })
  const animate = vi.spyOn(Element.prototype, 'animate')
  fireEvent.click(screen.getByRole('button', { name: 'Escanear etiqueta' }))
  expect(animate).toHaveBeenCalled()

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.getByPlaceholderText('Nombre del producto')).toHaveValue(
    'Contramuslo deshuesado',
  )

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(
    screen.getByRole('dialog', { name: '¿Descartar los cambios?' }),
  ).toBeInTheDocument()
})

test('an edited line editor asks, and «Descartar» goes back to the table', async () => {
  const { onClose } = renderSheet([
    item({ id: 'a', name: 'Contramuslo', quantity: '2' }),
  ])
  fireEvent.click(
    screen.getByRole('button', { name: /^Ajustar Contramuslo\b/ }),
  )
  fireEvent.change(screen.getByPlaceholderText('Nombre del producto'), {
    target: { value: 'Contramuslo deshuesado' },
  })
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(
    screen.getByRole('dialog', { name: '¿Descartar los cambios?' }),
  ).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }))
  expect(screen.getByPlaceholderText('Nombre del producto')).toHaveValue(
    'Contramuslo deshuesado',
  )

  fireEvent.keyDown(document, { key: 'Escape' })
  fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  const body = vi.mocked(closePurchase).mock.calls.at(-1)![2]
  expect(body.lines[0]).toMatchObject({ item_id: 'a', name: 'Contramuslo' })
  expect(onClose).not.toHaveBeenCalled()
})

test('fades every label scan phase swap', async () => {
  let resolveLabel!: (label: LabelRead | null) => void
  vi.mocked(getLabel).mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveLabel = resolve
      }),
  )
  const animate = vi.spyOn(Element.prototype, 'animate')
  renderSheet([item({ id: 'a', name: 'Contramuslo', quantity: '1' })])
  expect(animate).not.toHaveBeenCalled()

  fireEvent.click(chip('Contramuslo')!)
  expect(animate).toHaveBeenCalled()

  animate.mockClear()
  fireEvent.click(screen.getByRole('button', { name: 'leer etiqueta' }))
  expect(animate).toHaveBeenCalled()

  animate.mockClear()
  resolveLabel(LABEL)
  expect(await screen.findByText('Etiqueta leída')).toBeInTheDocument()
  expect(animate).toHaveBeenCalled()

  animate.mockClear()
  fireEvent.click(screen.getByRole('button', { name: 'Volver a escanear' }))
  expect(animate).toHaveBeenCalled()
})

test('reopening the label scan after a read fades the camera only once', async () => {
  vi.mocked(getLabel).mockResolvedValue(LABEL)
  const animate = vi.spyOn(Element.prototype, 'animate')
  renderSheet([
    item({ id: 'a', name: 'Contramuslo', quantity: '1' }),
    item({ id: 'b', name: 'Pechuga', quantity: '1' }),
  ])

  fireEvent.click(chip('Contramuslo')!)
  await scanAndUse()

  animate.mockClear()
  fireEvent.click(chip('Pechuga')!)
  expect(animate).toHaveBeenCalledOnce()
})

test('a line whose format went back to its name closes with the undo', async () => {
  renderSheet([
    item({
      id: 'a',
      name: 'Medias',
      name_as_entered: 'Medias de malla',
      pack: { count: 1, content: null, unit: null, container: 'malla' },
      pack_source: 'name',
      pack_container_source: 'name',
    }),
  ])
  fireEvent.click(screen.getByRole('button', { name: /^Ajustar Medias\b/ }))
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Deshacer: dejar «malla» en el nombre',
    }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  fireEvent.click(screen.getByRole('button', { name: /^Guardar compra/ }))
  await waitFor(() => expect(closePurchase).toHaveBeenCalled())
  const body = vi.mocked(closePurchase).mock.calls.at(-1)![2]
  expect(body.lines[0]).toMatchObject({
    item_id: 'a',
    name: 'Medias de malla',
    undo_pack_from_name: true,
  })
  expect(body.lines[0]).not.toHaveProperty('pack')
})

test('the price of another product of the category is never suggested', async () => {
  const entry = {
    item_id: 'i1',
    name: 'Leche',
    price_per: null,
    store: 'Mercadona',
    quantity: '1',
    is_sin_precio: false,
    reduced: false,
    price_before: null,
    pack: null,
  }
  vi.mocked(getPriceHistory).mockResolvedValue({
    category: { id: 'en:milks', name: 'Leches' },
    store_order: ['mercadona'],
    entries: [
      {
        ...entry,
        brand: 'Pascual',
        own: false,
        amount: 9.99,
        purchased_at: '2026-07-01T09:00:00',
      },
      {
        ...entry,
        brand: null,
        own: true,
        amount: 2.5,
        purchased_at: '2026-06-01T09:00:00',
      },
    ],
  })
  renderSheet([item({ id: 'a', name: 'Leche', price: null, quantity: '1' })])
  await waitFor(() =>
    expect(
      screen.getByText(/Confirmar el precio sugerido/),
    ).toBeInTheDocument(),
  )
  expect(screen.queryByText(/9,99/)).not.toBeInTheDocument()
})
