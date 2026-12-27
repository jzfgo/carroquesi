import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError, getBarcode, getPriceHistory } from '../lib/api'
import { loadCategories } from '../lib/categories'
import type { ListItem, Member, PriceHistoryResponse } from '../types'
import { ItemFichaSheet } from './ItemFichaSheet'

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>()
  return {
    ...actual,
    getPriceHistory: vi.fn(() =>
      Promise.resolve({ entries: [], category: null, store_order: [] }),
    ),
    getBarcode: vi.fn(),
  }
})

vi.mock('../lib/categories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/categories')>()
  return {
    ...actual,
    loadCategories: vi.fn(() =>
      Promise.resolve([
        { id: 'en:coffees', name: 'Cafés' },
        { id: 'en:ground-coffees', name: 'Cafés molidos' },
        { id: 'en:decaf', name: 'Descafeinados' },
        { id: 'en:milks', name: 'Leches' },
      ]),
    ),
  }
})

vi.mock('./CameraScanner', () => ({
  CameraScanner: ({ onDetect }: { onDetect: (raw: string) => void }) => (
    <button onClick={() => onDetect('8480000118325')}>Leer (mock)</button>
  ),
}))

const history: PriceHistoryResponse = {
  category: null,
  store_order: ['mercadona'],
  entries: [
    {
      item_id: 'i1',
      name: 'Leche entera',
      brand: 'Puleva',
      own: true,
      amount: 0.89,
      is_sin_precio: false,
      reduced: false,
      price_before: null,
      pack: null,
      price_per: null,
      purchased_at: '2026-07-22T10:00:00Z',
      quantity: '6 ud',
      store: 'Mercadona',
    },
  ],
}

const NO_HISTORY: PriceHistoryResponse = {
  entries: [],
  category: null,
  store_order: [],
}

const item: ListItem = {
  id: 'i1',
  list_id: 'l1',
  name: 'Leche entera',
  quantity: '6 ud',
  purchased_quantity: null,
  brand: 'Puleva',
  stores: ['Mercadona'],
  purchased: false,
  purchased_at: null,
  purchase_has_receipt: false,
  bought_by_weight: false,
  ean: '8410188012374',
  price: 0.89,
  price_per: null,
  price_store: 'Mercadona',
  added_by: 'u1',
  created_at: '2026-07-18T09:00:00Z',
  updated_at: '2026-07-18T09:00:00Z',
}

const members = new Map<string, Member>([
  [
    'u1',
    {
      id: 'u1',
      displayName: 'Marta',
      initial: 'M',
      color: '#000',
      photoUrl: null,
    },
  ],
])

function renderSheet(
  over: Partial<ListItem> = {},
  props: Record<string, unknown> = {},
  filled: Partial<ListItem> = {},
) {
  const handlers = {
    onSave: vi.fn(async (patch: object): Promise<ListItem | null> => ({
      ...item,
      ...over,
      ...patch,
      ...filled,
    })),
    onToast: vi.fn(),
    onClose: vi.fn(),
  }
  const getToken = vi.fn(() => Promise.resolve('t'))
  const sheet = (line: Partial<ListItem>) => (
    <ItemFichaSheet
      item={{ ...item, ...line }}
      members={members}
      displayStore={(raw) => raw}
      getToken={getToken}
      listId="l1"
      listItems={[]}
      {...handlers}
      onSave={(_id, patch) => handlers.onSave(patch)}
      {...props}
    />
  )
  const { rerender } = render(sheet(over))
  const update = (next: Partial<ListItem>) =>
    rerender(sheet({ ...over, ...next }))
  return { ...handlers, update }
}

async function saveDraft() {
  const button = await screen.findByRole('button', { name: 'Guardar' })
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getPriceHistory).mockResolvedValue(NO_HISTORY)
})

test('renders the four blocks: último precio, price history, producto fields, and rastro', async () => {
  vi.mocked(getPriceHistory).mockResolvedValueOnce(history)
  renderSheet()

  expect(screen.getByText('Último precio')).toBeInTheDocument()
  expect(
    screen.getByRole('dialog', { name: 'Leche entera' }),
  ).toBeInTheDocument()

  await screen.findByRole('button', { name: /Ver el historial/ })

  expect(screen.getByText('Producto')).toBeInTheDocument()
  for (const label of ['Nombre', 'Marca', 'Cantidad', 'Tiendas', 'Código']) {
    expect(screen.getByText(label)).toBeInTheDocument()
  }
  expect(screen.getByText('8410188012374')).toBeInTheDocument()

  expect(screen.getByText('Rastro')).toBeInTheDocument()
  expect(screen.getByText(/Lo añadió/)).toBeInTheDocument()
  expect(screen.getByText('Marta').tagName).toBe('B')
})

test('a reduced last price with a known old price shows it and the saving', async () => {
  vi.mocked(getPriceHistory).mockResolvedValueOnce({
    ...history,
    entries: [
      {
        item_id: 'i1',
        name: 'Leche entera',
        brand: 'Puleva',
        own: true,
        amount: 8.82,
        is_sin_precio: false,
        reduced: true,
        price_before: 12.6,
        pack: null,
        price_per: 'KILOGRAM',
        purchased_at: '2026-11-10T10:00:00Z',
        quantity: '0,346 kg',
        store: 'Mercadona',
      },
    ],
  })
  renderSheet()
  expect(
    await screen.findByText(
      (_, el) =>
        el?.className === 'ficha__before' &&
        /^Antes 12,60\s€\/kg · 30\s% menos$/.test(el.textContent ?? ''),
    ),
  ).toBeInTheDocument()
})

test('a reduced price without an old price reads like any other', async () => {
  vi.mocked(getPriceHistory).mockResolvedValueOnce({
    ...history,
    entries: [{ ...history.entries[0], reduced: true }],
  })
  renderSheet()
  await screen.findByRole('button', { name: /Ver el historial/ })
  expect(screen.queryByText(/Antes/)).not.toBeInTheDocument()
})

test('an empty field says so in words, not with a dash', () => {
  renderSheet({ brand: null, quantity: null, stores: [], ean: null })
  for (const empty of [
    'Sin marca',
    'Sin cantidad',
    'Sin formato',
    'Sin tiendas',
    'Sin código',
  ]) {
    expect(screen.getByText(empty)).toHaveClass('ficha__field-value--empty')
  }
  expect(screen.queryByText('—')).toBeNull()
})

test('the Nombre field opens the rename editor in place and steps back', () => {
  renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /nombre/i }))
  expect(
    screen.getByRole('textbox', { name: 'Nombre del producto' }),
  ).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /cancelar/i })).toBeNull()

  fireEvent.keyDown(document, { key: 'Escape' })
  expect(
    screen.queryByRole('textbox', { name: 'Nombre del producto' }),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /nombre/i })).toBeInTheDocument()
})

test('clearing the rename input empties it without saving and disables Hecho', () => {
  const { onSave } = renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /nombre/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Borrar nombre' }))
  expect(
    screen.getByRole('textbox', { name: 'Nombre del producto' }),
  ).toHaveValue('')
  expect(screen.queryByRole('button', { name: 'Borrar nombre' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Hecho' })).toBeDisabled()
  expect(onSave).not.toHaveBeenCalled()
})

test('Hecho on an unchanged name steps back with nothing to save', () => {
  const { onSave } = renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /nombre/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  expect(screen.getByRole('button', { name: /nombre/i })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
  expect(onSave).not.toHaveBeenCalled()
})

test('renaming saves the trimmed value', async () => {
  const { onSave } = renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /nombre/i }))
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Nombre del producto' }),
    {
      target: { value: '  Leche desnatada  ' },
    },
  )
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({ name: 'Leche desnatada' })
})

test('Marca and Cantidad edit inside the sheet, and «Guardar» sends both at once', async () => {
  const { onSave, onClose } = renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /marca/i }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Marca' }), {
    target: { value: 'Pascual' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))

  fireEvent.click(screen.getByRole('button', { name: /cantidad/i }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Cantidad' }), {
    target: { value: '2' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  expect(onSave).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getAllByText(/Pascual/).length).toBeGreaterThan(0)

  await saveDraft()
  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave).toHaveBeenCalledWith({ brand: 'Pascual', quantity: '2' })
})

test('Tiendas edits inside the sheet', async () => {
  const { onSave } = renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /tiendas/i }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Nueva tienda' }), {
    target: { value: 'Lidl' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Añadir tienda' }))
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({ stores: ['Mercadona', 'Lidl'] })
})

function editBrand(to: string) {
  fireEvent.click(screen.getByRole('button', { name: /marca/i }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Marca' }), {
    target: { value: to },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
}

test('a new own brand shows its store before the save', () => {
  renderSheet({ stores: [] })
  const stores = () => screen.getByRole('button', { name: /tiendas/i })
  expect(stores()).not.toHaveTextContent('Mercadona')
  editBrand('Hacendado')
  expect(stores()).toHaveTextContent('Mercadona')
  editBrand('Puleva')
  expect(stores()).not.toHaveTextContent('Mercadona')
})

test('«Guardar» appears only while there are edits', () => {
  renderSheet({ purchased: true })
  expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
  editBrand('Pascual')
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeInTheDocument()
})

test('an edit put back as it was leaves nothing to save', () => {
  renderSheet({ purchased: true })
  editBrand('Pascual')
  editBrand('Puleva')
  expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
})

test('a save closes the sheet; a failed one keeps the edits', async () => {
  const { onSave, onClose } = renderSheet()
  onSave.mockResolvedValueOnce(null)
  editBrand('Pascual')

  await saveDraft()
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled(),
  )
  expect(onClose).not.toHaveBeenCalled()

  await saveDraft()
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(onSave).toHaveBeenCalledTimes(2)
})

test('closing the sheet with edits asks first, and discarding saves nothing', async () => {
  const { onSave, onClose } = renderSheet()
  editBrand('Pascual')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(onSave).not.toHaveBeenCalled()
})

test('closing the sheet without edits does not ask', async () => {
  const { onClose } = renderSheet()
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})

test('a dismiss inside an editor goes back to the sheet, not the list', () => {
  const { onClose } = renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /marca/i }))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByText('Producto')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /tiendas/i }))
  fireEvent.click(document.querySelector('.modal-sheet-scrim')!)
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByText('Producto')).toBeInTheDocument()
})

test('a purchased record can still correct its product fields', () => {
  renderSheet({ purchased: true })
  fireEvent.click(screen.getByRole('button', { name: /marca/i }))
  expect(screen.getByRole('textbox', { name: 'Marca' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull()
  fireEvent.keyDown(document, { key: 'Escape' })
  fireEvent.click(screen.getByRole('button', { name: /nombre/i }))
  expect(
    screen.getByRole('textbox', { name: 'Nombre del producto' }),
  ).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull()
})

test('edit sub-steps have no Cancelar button', () => {
  renderSheet({ purchased: true })
  for (const name of [
    /nombre/i,
    /marca/i,
    /cantidad/i,
    /formato/i,
    /tiendas/i,
    /^código/i,
    /^precio/i,
  ]) {
    fireEvent.click(screen.getByRole('button', { name }))
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
  }
})

const sibling = (name: string, brand: string | null, id: string) => ({
  ...item,
  id,
  name,
  brand,
})

test('renaming suggests the products the list already has', async () => {
  const { onSave } = renderSheet(
    {},
    {
      listItems: [
        item,
        sibling('Leche entera', 'Puleva', 'i2'),
        sibling('LECHE semidesnatada', 'Pascual', 'i3'),
        sibling('Leche semidesnatada', 'Pascual', 'i4'),
        sibling('Pan', null, 'i5'),
      ],
    },
  )
  fireEvent.click(screen.getByRole('button', { name: /nombre/i }))
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Nombre del producto' }),
    { target: { value: 'léche' } },
  )

  const suggestions = screen.getAllByRole('button', { name: /pascual/i })
  expect(suggestions).toHaveLength(1)
  expect(screen.queryByRole('button', { name: /puleva/i })).toBeNull()
  expect(screen.queryByRole('button', { name: /^pan/i })).toBeNull()

  fireEvent.click(suggestions[0])
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({
    name: 'LECHE semidesnatada',
    brand: 'Pascual',
  })
})

test('renaming a purchased record warns that its prices move', () => {
  renderSheet({ purchased: true })
  fireEvent.click(screen.getByRole('button', { name: /nombre/i }))
  expect(screen.getByText(/historial de precios/i)).toBeInTheDocument()
})

test('renaming a pending line says nothing about prices', () => {
  renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /nombre/i }))
  expect(screen.queryByText(/historial de precios/i)).toBeNull()
})

test('does not render «Volver a comprar» or «Eliminar producto» inside the ficha', () => {
  renderSheet({ purchased: true })
  expect(
    screen.queryByRole('button', { name: /volver a comprar/i }),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: /eliminar producto/i }),
  ).not.toBeInTheDocument()
})

const water = {
  item_id: 'i1',
  name: 'Leche entera',
  brand: 'Puleva',
  own: true,
  amount: 3.48,
  is_sin_precio: false,
  reduced: false,
  price_before: null,
  pack: { count: 6, content: 1.5, unit: 'l' as const },
  price_per: null,
  purchased_at: '2026-11-10T10:00:00Z',
  quantity: '2',
  store: 'Mercadona',
}

test('with a format, «Último precio» is the shelf-label price', async () => {
  vi.mocked(getPriceHistory).mockResolvedValueOnce({
    ...history,
    entries: [water],
  })
  renderSheet()
  expect(
    await screen.findByText(
      (_, el) =>
        el?.className === 'ficha__last-amount' &&
        /^0,39\s€\/L$/.test(el.textContent ?? ''),
    ),
  ).toBeInTheDocument()
  expect(screen.getByText(/^6 × 1,5 L · Mercadona/)).toBeInTheDocument()
})

test('the Formato row shows the format and opens its editor', () => {
  renderSheet({ pack: { count: 6, content: 1.5, unit: 'l' } })
  const row = screen.getByRole('button', { name: /formato/i })
  expect(row).toHaveTextContent('6 × 1,5 L')
  fireEvent.click(row)
  expect(
    screen.getByRole('textbox', { name: 'Unidades por envase' }),
  ).toHaveValue('6')
  expect(
    screen.getByRole('textbox', { name: 'Peso de cada unidad' }),
  ).toHaveValue('1,5 L')
})

test('the Formato row reads the container after the size', () => {
  renderSheet({
    pack: { count: 6, content: 1.5, unit: 'l', container: 'botella' },
  })
  expect(screen.getByRole('button', { name: /formato/i })).toHaveTextContent(
    '6 × 1,5 L · botella',
  )
  expect(
    screen.queryByText('Sin tamaño: no se compara por litro'),
  ).not.toBeInTheDocument()
})

test('a container alone says why there is no price per litre', () => {
  renderSheet({
    pack: { count: 1, content: null, unit: null, container: 'brik' },
  })
  const row = screen.getByRole('button', { name: /formato/i })
  expect(row).toHaveTextContent('brik')
  expect(row).toHaveTextContent('Sin tamaño: no se compara por litro')
})

test.each([
  ['name' as const, true],
  ['manual' as const, false],
])(
  'with the size %s and the container from the name, the note says so: %s',
  (pack_source, shown) => {
    renderSheet({
      pack: { count: 1, content: 1.5, unit: 'l', container: 'botella' },
      pack_source,
      pack_container_source: 'name',
    })
    fireEvent.click(screen.getByRole('button', { name: /formato/i }))
    expect(screen.queryByText(/Sacado del nombre del producto/) !== null).toBe(
      shown,
    )
  },
)

test('a typed format is saved as typed, and the code goes with the old one', async () => {
  const { onSave } = renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /formato/i }))
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Unidades por envase' }),
    { target: { value: '12' } },
  )
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({
    pack: { count: 12, content: null, unit: null },
    pack_source: 'manual',
    ean: null,
  })
})

test('a format put back as it was keeps the code and leaves nothing to save', () => {
  renderSheet({ pack: { count: 6, content: 1.5, unit: 'l' } })
  for (const count of ['4', '6']) {
    fireEvent.click(screen.getByRole('button', { name: /formato/i }))
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Unidades por envase' }),
      { target: { value: count } },
    )
    fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  }
  expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
  expect(screen.getByText('8410188012374')).toBeInTheDocument()
})

test('a weight with no unit is refused and Hecho stays disabled', () => {
  renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /formato/i }))
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Peso de cada unidad' }),
    { target: { value: '1,5' } },
  )
  expect(screen.getByRole('alert')).toHaveTextContent('Añade la unidad')
  expect(screen.getByRole('button', { name: 'Hecho' })).toBeDisabled()
})

test('emptying both fields removes the format', async () => {
  const { onSave } = renderSheet({
    pack: { count: 6, content: 1.5, unit: 'l' },
  })
  fireEvent.click(screen.getByRole('button', { name: /formato/i }))
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Unidades por envase' }),
    { target: { value: '' } },
  )
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Peso de cada unidad' }),
    { target: { value: '' } },
  )
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ pack: null }))
})

test('a closed purchase can still correct its format', () => {
  renderSheet({ purchased: true })
  expect(screen.getByRole('button', { name: /formato/i })).toBeInTheDocument()
})

test('a weighed line has no Formato row', () => {
  renderSheet({ price_per: 'KILOGRAM' })
  expect(screen.queryByText('Formato')).not.toBeInTheDocument()
})

const OPEN = '2999-01-01T00:00:00Z'
const CLOSED = '2026-07-23T00:00:00Z'

const priceRow = () => screen.getByRole('button', { name: /^precio/i })
const priceInput = () => screen.getByRole('textbox', { name: 'Precio' })
const unit = (name: string) => screen.getByRole('radio', { name })
const done = () => screen.getByRole('button', { name: 'Hecho' })

function typePrice(value: string) {
  fireEvent.change(priceInput(), { target: { value } })
}

test('a pending line has no «En esta compra»', () => {
  renderSheet()
  expect(screen.queryByText('En esta compra')).not.toBeInTheDocument()
})

test('a bought line shows its price, amount, store and date', () => {
  renderSheet({
    purchased: true,
    purchased_at: '2026-07-22T10:00:00Z',
    purchase_store: 'Ahorramas',
  })
  expect(screen.getByText('En esta compra')).toBeInTheDocument()
  expect(screen.getByText(/^Ahorramas · 22 jul/)).toBeInTheDocument()
  expect(priceRow()).toHaveTextContent(/0,89\s€\/ud6 ud · 5,34\s€$/)
})

test.each([
  ['no price', { price: null }, /Sin precio$/],
  ['no quantity', { quantity: null }, /0,89\s€\/ud$/],
  [
    'per kilo with no weight',
    { price: 5.95, price_per: 'KILOGRAM' as const, quantity: '2 L' },
    /5,95\s€\/kg$/,
  ],
  [
    'the bought weight wins over the quantity',
    {
      price: 5.95,
      price_per: 'KILOGRAM' as const,
      quantity: '1 kg',
      purchased_quantity: '1.12 kg',
    },
    /5,95\s€\/kg1,12 kg · 6,66\s€$/,
  ],
])('the price row with %s', (_, over, text) => {
  renderSheet({ purchased: true, ...over })
  expect(priceRow()).toHaveTextContent(text)
})

test('the price and another field are saved in one request', async () => {
  const { onSave } = renderSheet({
    purchased: true,
    purchase_ends_at: CLOSED,
  })
  fireEvent.click(priceRow())
  typePrice('1,02')
  expect(screen.getByText(/^6,12\s€$/)).toBeInTheDocument()
  fireEvent.click(done())
  expect(priceRow()).toHaveTextContent(/1,02\s€\/ud/)
  expect(onSave).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: /nombre/i }))
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Nombre del producto' }),
    { target: { value: 'Leche' } },
  )
  fireEvent.click(done())
  await saveDraft()

  expect(onSave).toHaveBeenCalledTimes(1)
  expect(onSave).toHaveBeenCalledWith({
    name: 'Leche',
    price: 1.02,
    price_per: null,
  })
})

test('an untouched price saves nothing, whatever its decimals', () => {
  renderSheet({ purchased: true, price: 1.234 })
  fireEvent.click(priceRow())
  expect(priceInput()).toHaveValue('1,23')
  fireEvent.click(done())
  expect(
    screen.queryByRole('button', { name: 'Guardar' }),
  ).not.toBeInTheDocument()
})

test('changing the unit keeps the number and drops an amount with no weight', async () => {
  const { onSave } = renderSheet({ purchased: true })
  fireEvent.click(priceRow())
  expect(screen.getByText('Importe')).toBeInTheDocument()
  fireEvent.click(unit('€/kg'))
  expect(priceInput()).toHaveValue('0,89')
  expect(screen.queryByText('Importe')).not.toBeInTheDocument()
  fireEvent.click(done())
  expect(screen.queryByText('Formato')).not.toBeInTheDocument()
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({ price: 0.89, price_per: 'KILOGRAM' })
})

test.each([
  ['500 g', '€/kg'],
  ['1,2 kg', '€/kg'],
  ['6', '€/ud'],
  ['2 L', '€/ud'],
  ['500 ml', '€/ud'],
  [null, '€/ud'],
])('with no price, a quantity of %s opens on %s', (quantity, name) => {
  renderSheet({ purchased: true, price: null, quantity })
  fireEvent.click(priceRow())
  expect(unit(name)).toHaveAttribute('aria-checked', 'true')
})

test('a price opens on its own unit, not on the one of the quantity', () => {
  renderSheet({ purchased: true, quantity: '500 g' })
  fireEvent.click(priceRow())
  expect(unit('€/ud')).toHaveAttribute('aria-checked', 'true')
})

test('an open purchase can lose its price', async () => {
  const { onSave } = renderSheet({ purchased: true, purchase_ends_at: OPEN })
  fireEvent.click(priceRow())
  typePrice('')
  fireEvent.click(done())
  expect(priceRow()).toHaveTextContent('Sin precio')
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({ price: null, price_per: null })
})

test('a closed purchase cannot lose its price', () => {
  renderSheet({ purchased: true, purchase_ends_at: CLOSED })
  fireEvent.click(priceRow())
  typePrice('')
  expect(done()).toBeDisabled()
  fireEvent.keyDown(priceInput(), { key: 'Enter' })
  expect(priceInput()).toBeInTheDocument()
})

test.each(['0', 'abc'])('«%s» is not a price', (value) => {
  renderSheet({ purchased: true, purchase_ends_at: OPEN })
  fireEvent.click(priceRow())
  typePrice(value)
  expect(done()).toBeDisabled()
})

test('«Último precio» keeps the saved price while the draft waits', () => {
  renderSheet({ purchased: true })
  fireEvent.click(priceRow())
  typePrice('3')
  fireEvent.click(done())
  expect(screen.getByText('Último precio').parentElement).toHaveTextContent(
    /0,89/,
  )
})

const leche = {
  ean: '8480000118325',
  name: 'Leche semidesnatada',
  brand: 'Hacendado',
  stores: [],
  pack: { count: 6, content: 1, unit: 'l' as const },
  list_pack: null,
}

const blank = { name: 'Leche semidesnatada', brand: null, ean: null }

test('the Código row types a code by hand and fills only empty fields', async () => {
  vi.mocked(getBarcode).mockResolvedValue(leche)
  const { onSave, onToast } = renderSheet(blank)

  fireEvent.click(screen.getByRole('button', { name: /código\s*sin código/i }))
  const input = screen.getByRole('textbox', { name: 'Código' })
  fireEvent.change(input, { target: { value: '8480000' } })
  expect(screen.getByRole('button', { name: 'Hecho' })).toBeDisabled()
  fireEvent.change(input, { target: { value: '8480000118325' } })
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))

  await waitFor(() =>
    expect(getBarcode).toHaveBeenCalledWith(
      expect.any(Function),
      '8480000118325',
      'l1',
    ),
  )
  expect(screen.getByText('6 × 1 L')).toBeInTheDocument()
  expect(screen.getByText('de Open Food Facts')).toBeInTheDocument()
  expect(onSave).not.toHaveBeenCalled()
  expect(onToast).not.toHaveBeenCalled()
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({
    ean: '8480000118325',
    brand: 'Hacendado',
    pack: leche.pack,
    pack_source: 'openfoodfacts',
  })
  expect(onToast).toHaveBeenCalledWith({
    lead: 'Código guardado.',
    message: 'Marca y formato añadidos desde Open Food Facts.',
  })
})

test('the scan button reads a code with the same flow', async () => {
  vi.mocked(getBarcode).mockResolvedValue(leche)
  const { onSave } = renderSheet(blank)

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))

  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({
    ean: '8480000118325',
    brand: 'Hacendado',
    pack: leche.pack,
    pack_source: 'openfoodfacts',
  })
})

test.each([
  ['manual', 'brik'],
  ['name', 'brik'],
  ['openfoodfacts', null],
  ['copied', null],
] as const)(
  'a new code keeps the container unless another code gave it (%s)',
  async (source, container) => {
    vi.mocked(getBarcode).mockResolvedValue(leche)
    const { onSave } = renderSheet({
      ...blank,
      pack: { count: 1, content: 1, unit: 'l', container: 'brik' },
      pack_source: 'openfoodfacts',
      pack_container_source: source,
    })

    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear el código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))

    await saveDraft()
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        pack: container ? { ...leche.pack, container } : leche.pack,
        pack_source: 'openfoodfacts',
      }),
    )
  },
)

test('the save waits while a read code is looked up', async () => {
  let answer: (product: typeof leche) => void = () => {}
  vi.mocked(getBarcode).mockImplementation(
    () => new Promise((resolve) => (answer = resolve)),
  )
  renderSheet(blank)

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()

  await act(async () => answer(leche))
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled()
})

test('a brand typed while the code is looked up stays', async () => {
  let answer: (product: typeof leche) => void = () => {}
  vi.mocked(getBarcode).mockImplementation(
    () => new Promise((resolve) => (answer = resolve)),
  )
  const { onSave } = renderSheet(blank)

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))
  editBrand('Pascual')
  await act(async () => answer(leche))

  await saveDraft()
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({ ean: leche.ean, brand: 'Pascual' }),
  )
})

test('a format typed after a scan saves no code, so no code toast', async () => {
  const { onSave, onToast } = await scanLeche({})
  fireEvent.click(screen.getByRole('button', { name: /^formato/i }))
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Unidades por envase' }),
    { target: { value: '12' } },
  )
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith(
    expect.not.objectContaining({ ean: expect.anything() }),
  )
  expect(onToast).not.toHaveBeenCalled()
})

test('a code the catalogue does not know is saved anyway', async () => {
  vi.mocked(getBarcode).mockRejectedValue(new ApiError(404, 'Not found'))
  const { onSave, onToast } = renderSheet(blank)

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))

  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({ ean: '8480000118325' })
  expect(onToast).toHaveBeenCalledWith({
    lead: 'Código guardado.',
    message:
      'Open Food Facts no lo conoce, así que no hay más datos que añadir.',
  })
})

test('another code on the line asks before replacing it', async () => {
  vi.mocked(getBarcode).mockResolvedValue(leche)
  const { onSave } = renderSheet({ ...blank, ean: '8480000118318' })

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))
  expect(screen.getByText('¿Cambiar el código?')).toBeInTheDocument()
  expect(screen.getByText('Escaneado')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Dejar el que tiene' }))
  expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar el código' }))
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({
    ean: '8480000118325',
    brand: 'Hacendado',
    pack: leche.pack,
    pack_source: 'openfoodfacts',
  })
})

test.each([
  ['openfoodfacts' as const, true, 'Formato añadido desde Open Food Facts.'],
  ['copied' as const, true, 'Formato añadido desde Open Food Facts.'],
  ['manual' as const, false, ''],
])(
  'replacing a code replaces a guessed format before saving, never a manual one (source %s)',
  async (source, replaced, message) => {
    vi.mocked(getBarcode).mockResolvedValue({ ...leche, brand: null })
    const { onToast } = renderSheet({
      ...blank,
      ean: '8480000118318',
      pack: { count: 1, content: 1, unit: 'l' },
      pack_source: source,
    })

    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear el código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar el código' }))

    await waitFor(() => expect(getBarcode).toHaveBeenCalled())
    if (replaced) {
      expect(await screen.findByText('6 × 1 L')).toBeInTheDocument()
      expect(screen.getByText('de Open Food Facts')).toBeInTheDocument()
      expect(
        screen.queryByRole('group', { name: 'Formato en Open Food Facts' }),
      ).toBeNull()
    } else {
      expect(
        await screen.findByRole('group', {
          name: 'Formato en Open Food Facts',
        }),
      ).toBeInTheDocument()
    }

    await saveDraft()

    await waitFor(() =>
      expect(onToast).toHaveBeenCalledWith({
        lead: 'Código guardado.',
        message,
      }),
    )
  },
)

const SIX_BY_ONE_AND_A_HALF = { count: 6, content: 1.5, unit: 'l' as const }

test.each([
  [
    'a format copied from the list',
    blank,
    { brand: null, list_pack: SIX_BY_ONE_AND_A_HALF },
    'de tu lista',
    'Formato copiado de otra línea de tu lista.',
  ],
  [
    'a brand from Open Food Facts and a format from the list',
    blank,
    { list_pack: SIX_BY_ONE_AND_A_HALF },
    'de tu lista',
    'Marca añadida desde Open Food Facts. Formato copiado de otra línea de tu lista.',
  ],
  [
    'no format on a line sold by weight',
    { ...blank, price_per: 'KILOGRAM' as const },
    { brand: null, list_pack: SIX_BY_ONE_AND_A_HALF },
    null,
    '',
  ],
])(
  'the sheet and toast reflect the filled format: %s',
  async (_, line, product, sourceLabel, message) => {
    vi.mocked(getBarcode).mockResolvedValue({ ...leche, ...product })
    const { onToast } = renderSheet(line)

    fireEvent.click(
      screen.getByRole('button', { name: 'Escanear el código de barras' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))

    await waitFor(() => expect(getBarcode).toHaveBeenCalled())
    if (sourceLabel) {
      expect(await screen.findByText('6 × 1,5 L')).toBeInTheDocument()
      expect(screen.getByText(sourceLabel)).toBeInTheDocument()
      expect(
        screen.queryByRole('group', { name: 'Formato en Open Food Facts' }),
      ).toBeNull()
    } else {
      expect(screen.queryByText('6 × 1,5 L')).toBeNull()
    }

    await saveDraft()

    await waitFor(() =>
      expect(onToast).toHaveBeenCalledWith({
        lead: 'Código guardado.',
        message,
      }),
    )
  },
)

test('a code Open Food Facts does not know still shows and saves the list format', async () => {
  vi.mocked(getBarcode).mockResolvedValue({
    ean: leche.ean,
    name: null,
    brand: null,
    stores: [],
    pack: null,
    list_pack: SIX_BY_ONE_AND_A_HALF,
  })
  const { onSave, onToast } = renderSheet(blank)

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))

  expect(await screen.findByText('6 × 1,5 L')).toBeInTheDocument()
  expect(screen.getByText('de tu lista')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /open food facts/i })).toBeNull()

  await saveDraft()

  expect(onSave).toHaveBeenCalledWith({
    ean: leche.ean,
    pack: SIX_BY_ONE_AND_A_HALF,
    pack_source: 'copied',
  })
  await waitFor(() =>
    expect(onToast).toHaveBeenCalledWith({
      lead: 'Código guardado.',
      message:
        'Open Food Facts no lo conoce. Formato copiado de otra línea de tu lista.',
    }),
  )
})

test('a new code whose list format matches the current one still relabels it', async () => {
  vi.mocked(getBarcode).mockResolvedValue({
    ...leche,
    brand: null,
    list_pack: leche.pack,
  })
  const { onSave } = renderSheet({
    ...blank,
    ean: '8480000118318',
    pack: leche.pack,
    pack_source: 'openfoodfacts',
  })

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar el código' }))

  expect(await screen.findByText('de tu lista')).toBeInTheDocument()

  await saveDraft()

  expect(onSave).toHaveBeenCalledWith({ ean: leche.ean })
})

test('rescanning the line own code keeps the format source it had', async () => {
  vi.mocked(getBarcode).mockResolvedValue({ ...leche, list_pack: leche.pack })
  renderSheet({
    ...blank,
    ean: leche.ean,
    brand: 'Hacendado',
    pack: leche.pack,
    pack_source: 'openfoodfacts',
  })

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))

  await waitFor(() => expect(getBarcode).toHaveBeenCalled())
  expect(await screen.findByText('de Open Food Facts')).toBeInTheDocument()
  expect(screen.queryByText('de tu lista')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
})

test('going back to the line own code after another one restores its format source', async () => {
  vi.mocked(getBarcode)
    .mockResolvedValueOnce({ ...leche, ean: '8480000118318', brand: null })
    .mockResolvedValueOnce({ ...leche, list_pack: leche.pack })
  renderSheet({
    ...blank,
    ean: leche.ean,
    brand: 'Hacendado',
    pack: leche.pack,
    pack_source: 'copied',
  })

  fireEvent.click(
    screen.getByRole('button', { name: /código\s*8480000118325/i }),
  )
  fireEvent.change(screen.getByRole('textbox', { name: 'Código' }), {
    target: { value: '8480000118318' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar el código' }))
  expect(await screen.findByText('de Open Food Facts')).toBeInTheDocument()

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar el código' }))

  expect(await screen.findByText('de tu lista')).toBeInTheDocument()
  expect(screen.queryByText('de Open Food Facts')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
})

test('going back to a line own code with no saved format takes its list format', async () => {
  vi.mocked(getBarcode)
    .mockResolvedValueOnce({ ...leche, ean: '8480000118318', brand: null })
    .mockResolvedValueOnce({ ...leche, list_pack: leche.pack })
  renderSheet({ ...blank, ean: leche.ean, brand: 'Hacendado' })

  fireEvent.click(
    screen.getByRole('button', { name: /código\s*8480000118325/i }),
  )
  fireEvent.change(screen.getByRole('textbox', { name: 'Código' }), {
    target: { value: '8480000118318' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar el código' }))
  expect(await screen.findByText('de Open Food Facts')).toBeInTheDocument()

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar el código' }))

  expect(await screen.findByText('de tu lista')).toBeInTheDocument()
  expect(screen.queryByText('de Open Food Facts')).toBeNull()
})

test('a format the server filled after a failed lookup still shows in the toast', async () => {
  vi.mocked(getBarcode).mockRejectedValue(new ApiError(503, 'Cache error'))
  const { onToast } = renderSheet(
    blank,
    {},
    {
      pack: SIX_BY_ONE_AND_A_HALF,
      pack_source: 'copied',
    },
  )

  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))
  await waitFor(() => expect(getBarcode).toHaveBeenCalled())

  await saveDraft()

  await waitFor(() =>
    expect(onToast).toHaveBeenCalledWith({
      lead: 'Código guardado.',
      message: 'Formato copiado de otra línea de tu lista.',
    }),
  )
})

async function scanLeche(over: Partial<ListItem>) {
  vi.mocked(getBarcode).mockResolvedValue(leche)
  const handlers = renderSheet({ ...blank, ...over })
  fireEvent.click(
    screen.getByRole('button', { name: 'Escanear el código de barras' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Leer (mock)' }))
  await waitFor(() => expect(getBarcode).toHaveBeenCalled())
  return handlers
}

test('a name the catalogue spells otherwise is a suggestion, open after the scan', async () => {
  const { onSave } = await scanLeche({ name: 'Leche' })

  const tip = await screen.findByRole('group', {
    name: 'Nombre en Open Food Facts',
  })
  expect(tip).toHaveTextContent('Leche semidesnatada')
  expect(tip).toHaveTextContent('de Open Food Facts')

  fireEvent.click(screen.getByRole('button', { name: 'Usar' }))
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'Leche semidesnatada' }),
  )
})

test('a taken suggestion can be undone while the sheet is open', async () => {
  const { onSave } = await scanLeche({ name: 'Leche' })
  await screen.findByRole('group', { name: 'Nombre en Open Food Facts' })
  fireEvent.click(screen.getByRole('button', { name: 'Usar' }))
  fireEvent.click(screen.getByRole('button', { name: 'Deshacer nombre' }))
  expect(
    screen.getByRole('group', { name: 'Nombre anterior' }),
  ).toHaveTextContent('Antes')
  fireEvent.click(screen.getByRole('button', { name: 'Restaurar' }))
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({
    ean: '8480000118325',
    brand: 'Hacendado',
    pack: leche.pack,
    pack_source: 'openfoodfacts',
  })
})

test('typing the old format back after a taken suggestion keeps the scanned code', async () => {
  const { onSave } = await scanLeche({
    pack: { count: 12, content: 1, unit: 'l' },
  })
  await screen.findByRole('group', { name: 'Formato en Open Food Facts' })
  fireEvent.click(screen.getByRole('button', { name: 'Usar' }))
  fireEvent.click(screen.getByRole('button', { name: /^formato/i }))
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Unidades por envase' }),
    { target: { value: '12' } },
  )
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({
    ean: '8480000118325',
    brand: 'Hacendado',
  })
})

test('a taken suggestion folds its tip, leaving only the undo', async () => {
  await scanLeche({ name: 'Leche' })
  await screen.findByRole('group', { name: 'Nombre en Open Food Facts' })
  fireEvent.click(screen.getByRole('button', { name: 'Usar' }))
  expect(
    screen.queryByRole('group', { name: 'Nombre en Open Food Facts' }),
  ).toBeNull()
  expect(screen.queryByRole('group', { name: 'Nombre anterior' })).toBeNull()
  expect(
    screen.getByRole('button', { name: 'Deshacer nombre' }),
  ).toBeInTheDocument()
})

test('a tap outside an open tip folds it and opens nothing beneath', async () => {
  await scanLeche({ name: 'Leche' })
  await screen.findByRole('group', { name: 'Nombre en Open Food Facts' })
  fireEvent.click(screen.getByRole('button', { name: /cantidad/i }), {
    detail: 1,
  })
  expect(
    screen.queryByRole('group', { name: 'Nombre en Open Food Facts' }),
  ).toBeNull()
  expect(screen.queryByRole('textbox')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /cantidad/i }), {
    detail: 1,
  })
  expect(screen.getByRole('textbox', { name: 'Cantidad' })).toBeInTheDocument()
})

test('a keyboard press outside an open tip still reaches its control', async () => {
  await scanLeche({ name: 'Leche' })
  await screen.findByRole('group', { name: 'Nombre en Open Food Facts' })
  fireEvent.click(screen.getByRole('button', { name: /cantidad/i }))
  expect(screen.getByRole('textbox', { name: 'Cantidad' })).toBeInTheDocument()
})

test('an ignored suggestion leaves the sheet', async () => {
  await scanLeche({ name: 'Leche' })
  await screen.findByRole('group', { name: 'Nombre en Open Food Facts' })
  fireEvent.click(screen.getByRole('button', { name: 'Ignorar' }))
  expect(
    screen.queryByRole('button', { name: 'Nombre en Open Food Facts' }),
  ).toBeNull()
})

test('a filled brand is no suggestion, a different one is', async () => {
  await scanLeche({ brand: 'Pascual' })
  expect(
    await screen.findByRole('group', { name: 'Marca en Open Food Facts' }),
  ).toBeInTheDocument()
})

test('a different format keeps the typed one and is offered with its source', async () => {
  const { onSave, onToast } = await scanLeche({
    brand: 'Hacendado',
    pack: { count: 12, content: 1, unit: 'l' },
    pack_source: 'manual',
  })
  const tip = await screen.findByRole('group', {
    name: 'Formato en Open Food Facts',
  })
  expect(tip).toHaveTextContent('6 × 1 L')
  fireEvent.click(screen.getByRole('button', { name: 'Usar' }))
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({
    pack: leche.pack,
    pack_source: 'openfoodfacts',
    ean: '8480000118325',
  })
  expect(onToast).toHaveBeenCalledWith({
    lead: 'Código guardado.',
    message: '',
  })
})

test('opening the sheet looks nothing up: no suggestion without a scan', async () => {
  renderSheet({ name: 'Leche', ean: '8480000118325' })
  await waitFor(() => expect(getPriceHistory).toHaveBeenCalled())
  expect(getBarcode).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: /open food facts/i })).toBeNull()
})

test.each([
  ['openfoodfacts' as const, 'de Open Food Facts'],
  ['copied' as const, 'de tu lista'],
])('a format with source %s says where it came from', (pack_source, label) => {
  renderSheet({
    pack: { count: 6, content: 1, unit: 'l' },
    pack_source,
  })
  expect(screen.getByText(label)).toBeInTheDocument()
})

const cutFromName: Partial<ListItem> = {
  name: 'Medias',
  name_as_entered: 'Medias de malla',
  pack: { count: 1, content: null, unit: null, container: 'malla' },
  pack_source: 'name',
  pack_container_source: 'name',
}

test('a format taken from the name says so and can be undone', async () => {
  const { onSave } = renderSheet(cutFromName)
  expect(screen.getByText('del nombre ·')).toBeInTheDocument()

  fireEvent.click(
    screen.getByRole('button', {
      name: 'Deshacer: devolver «malla» al nombre',
    }),
  )

  expect(screen.getAllByText('Medias de malla').length).toBeGreaterThan(0)
  expect(screen.queryByRole('button', { name: /^Deshacer/ })).toBeNull()
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({
    name: 'Medias de malla',
    undo_pack_from_name: true,
  })
})

test('an undo the server refuses keeps the sheet open with the draft', async () => {
  const { onSave, onClose } = renderSheet(cutFromName)
  onSave.mockResolvedValueOnce(null)
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Deshacer: devolver «malla» al nombre',
    }),
  )
  await saveDraft()
  await waitFor(() => expect(onSave).toHaveBeenCalled())
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled()
  expect(screen.getAllByText('Medias de malla').length).toBeGreaterThan(0)
})

test('a format from the name offers one way to the editor', () => {
  renderSheet(cutFromName)
  const edits = screen.getAllByRole('button', { name: /^Cambiar formato/ })
  expect(edits).toHaveLength(1)
  fireEvent.click(edits[0])
  expect(screen.getByRole('textbox', { name: 'Envase' })).toHaveValue('malla')
})

test('a format from the name with no typed name to go back to has no undo', () => {
  renderSheet({ ...cutFromName, name_as_entered: null })
  expect(screen.getByText('del nombre')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Deshacer/ })).toBeNull()
})

test('the main view has no subtitle, while the barcode step keeps its own', () => {
  renderSheet({ brand: 'Marcilla', stores: ['Mercadona', 'Carrefour'] })
  expect(document.querySelector('.ficha__subtitle')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: /^Código/ }))
  const subtitle = document.querySelector('.ficha__subtitle')
  expect(subtitle).not.toBeNull()
  expect(subtitle).toHaveTextContent('Código de barras')
})

test('the Producto fields show the input bar sigils as hidden glyphs', () => {
  renderSheet({
    ...cutFromName,
    brand: 'Marcilla',
    quantity: '2',
    stores: ['Mercadona'],
    ean: '8410091034210',
  })

  const glyphs = [...document.querySelectorAll('.ficha__field-glyph')]
  expect(glyphs.map((el) => el.textContent)).toEqual([
    'Aa',
    '#',
    '≈',
    '+',
    '*',
    '@',
    '|',
  ])
  for (const el of glyphs) {
    expect(el).toHaveAttribute('aria-hidden', 'true')
  }
  expect(glyphs[0]).toHaveClass('ficha__field-glyph--compact')
  for (const el of glyphs.slice(1)) {
    expect(el).not.toHaveClass('ficha__field-glyph--compact')
  }

  expect(screen.getByRole('button', { name: /^Nombre/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Marca/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Cantidad/ })).toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: /^Cambiar formato/ }),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Tiendas/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Código/ })).toBeInTheDocument()
})

test('a weighed item hides the Formato row and its glyph', () => {
  renderSheet({
    price_per: 'KILOGRAM',
    brand: 'Marcilla',
    quantity: '1 kg',
    stores: ['Mercadona'],
    ean: '8410091034210',
  })

  const glyphs = [...document.querySelectorAll('.ficha__field-glyph')]
  expect(glyphs.map((el) => el.textContent)).toEqual([
    'Aa',
    '#',
    '≈',
    '+',
    '@',
    '|',
  ])
})

const guessed: Partial<ListItem> = {
  category: { id: 'en:milks', name: 'Leches' },
  category_source: 'ai',
}

function categoryRow() {
  return screen.getByRole('button', {
    name: /^(Cambiar categoría|Categoría(?! sugerida))/,
  })
}

test('an AI guess reads in normal weight behind a Sparkles badge, tip closed', () => {
  renderSheet(guessed)

  expect(categoryRow()).toHaveAccessibleName(
    'Cambiar categoría. Sugerencia de la IA: Leches',
  )
  expect(screen.getByText('Leches')).toHaveClass('ficha__field-value--guess')
  const badge = screen.getByRole('button', {
    name: 'Categoría sugerida por IA',
  })
  expect(badge).toHaveAttribute('aria-expanded', 'false')
  expect(badge).not.toHaveClass('ficha__badge--pulse')
  expect(screen.queryByText('Sugerido por IA')).not.toBeInTheDocument()
})

test('a category from Open Food Facts is a fact with its source', () => {
  renderSheet({ ...guessed, category_source: 'openfoodfacts' })

  expect(screen.getByText('Leches')).not.toHaveClass(
    'ficha__field-value--guess',
  )
  expect(screen.getByText('de Open Food Facts')).toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Categoría sugerida por IA' }),
  ).not.toBeInTheDocument()
})

test('a typed category carries no note and no category reads «Sin categoría»', () => {
  renderSheet({ ...guessed, category_source: 'typed', ean: null })
  expect(screen.getByText('Leches')).toBeInTheDocument()
  expect(screen.queryByText('de Open Food Facts')).not.toBeInTheDocument()
})

test('a product with no category reads «Sin categoría»', () => {
  renderSheet()
  expect(screen.getByText('Sin categoría')).toBeInTheDocument()
})

test('✓ accepts the guess into the draft and saving sends its id', async () => {
  const { onSave } = renderSheet(guessed)

  fireEvent.click(
    screen.getByRole('button', { name: 'Categoría sugerida por IA' }),
  )
  expect(screen.getByText('Sugerido por IA')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Usar' }))

  expect(screen.getByText('Leches')).not.toHaveClass(
    'ficha__field-value--guess',
  )
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({ category: 'en:milks' })
})

test('✕ drops the guess without bringing up «Guardar»', () => {
  renderSheet(guessed)

  fireEvent.click(
    screen.getByRole('button', { name: 'Categoría sugerida por IA' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Ignorar' }))

  expect(screen.getByText('Sin categoría')).toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Guardar' }),
  ).not.toBeInTheDocument()
})

test('✕ then another field sends no category', async () => {
  const { onSave } = renderSheet(guessed)
  fireEvent.click(
    screen.getByRole('button', { name: 'Categoría sugerida por IA' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Ignorar' }))
  fireEvent.click(screen.getByRole('button', { name: /^Cantidad/ }))
  const input = await screen.findByRole('textbox')
  fireEvent.change(input, { target: { value: '2' } })
  fireEvent.keyDown(input, { key: 'Enter' })

  await saveDraft()
  expect(onSave).toHaveBeenCalledWith(
    expect.not.objectContaining({ category: expect.anything() }),
  )
})

test('the picker shows the suggestion on top, then all of them A to Z', async () => {
  renderSheet(guessed)
  fireEvent.click(categoryRow())

  expect(screen.getByRole('textbox', { name: 'Buscar categoría' })).toHaveValue(
    '',
  )
  const top = await screen.findByRole('list', { name: 'Sugerida' })
  expect(top).toHaveTextContent('Leches')
  expect(screen.getByRole('img', { name: 'Sugerencia de la IA' })).toBeTruthy()
  const all = screen.getByRole('list', { name: 'Todas' })
  expect(
    Array.from(all.querySelectorAll('button')).map((b) => b.textContent),
  ).toEqual(['Cafés', 'Cafés molidos', 'Descafeinados', 'Leches'])
})

test('a fact sits on top under «Actual»; with none there is no top block', async () => {
  renderSheet({ ...guessed, category_source: 'typed' })
  fireEvent.click(categoryRow())
  expect(await screen.findByRole('list', { name: 'Actual' })).toBeTruthy()
})

test('with no category the picker has no top block', async () => {
  renderSheet()
  fireEvent.click(categoryRow())
  await screen.findByRole('list', { name: 'Todas' })
  expect(screen.queryByRole('list', { name: 'Actual' })).toBeNull()
  expect(screen.queryByRole('list', { name: 'Sugerida' })).toBeNull()
})

test('the search matches the start of each word, without accents', async () => {
  renderSheet()
  fireEvent.click(categoryRow())
  await screen.findByRole('list', { name: 'Todas' })
  fireEvent.change(screen.getByRole('textbox', { name: 'Buscar categoría' }), {
    target: { value: 'CAFE' },
  })

  const found = screen.getByRole('list', { name: 'Categorías' })
  expect(
    Array.from(found.querySelectorAll('button')).map((b) => b.textContent),
  ).toEqual(['Cafés', 'Cafés molidos'])
})

test('a search with no match says so', async () => {
  renderSheet()
  fireEvent.click(categoryRow())
  await screen.findByRole('list', { name: 'Todas' })
  fireEvent.change(screen.getByRole('textbox', { name: 'Buscar categoría' }), {
    target: { value: 'bombilla' },
  })
  expect(
    screen.getByText(
      'Ninguna categoría coincide con «bombilla». Prueba con una más general.',
    ),
  ).toBeInTheDocument()
})

test('a vocabulary that failed to load says so, and opening the picker retries', async () => {
  vi.mocked(loadCategories).mockResolvedValueOnce([])
  renderSheet()
  await waitFor(() => expect(loadCategories).toHaveBeenCalledTimes(1))
  vi.mocked(loadCategories).mockResolvedValueOnce([])
  fireEvent.click(categoryRow())

  expect(
    await screen.findByText('No se pudieron cargar las categorías.'),
  ).toBeInTheDocument()
  expect(loadCategories).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('list', { name: 'Todas' })).toBeNull()

  fireEvent.change(screen.getByRole('textbox', { name: 'Buscar categoría' }), {
    target: { value: 'leche' },
  })
  expect(
    screen.getByText('No se pudieron cargar las categorías.'),
  ).toBeInTheDocument()
  expect(screen.queryByText(/Ninguna categoría coincide/)).toBeNull()
})

test('a pick goes back to the sheet and saves as a change', async () => {
  const { onSave } = renderSheet(guessed)
  fireEvent.click(categoryRow())
  fireEvent.click(await screen.findByRole('button', { name: 'Cafés molidos' }))

  expect(screen.getByText('Cafés molidos')).toBeInTheDocument()
  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({ category: 'en:ground-coffees' })
})

test('picking the suggested one is the same as ✓', async () => {
  const { onSave } = renderSheet(guessed)
  fireEvent.click(categoryRow())
  const top = await screen.findByRole('list', { name: 'Sugerida' })
  fireEvent.click(top.querySelector('button')!)

  await saveDraft()
  expect(onSave).toHaveBeenCalledWith({ category: 'en:milks' })
})

test('picking the typed category it already has is no change', async () => {
  renderSheet({ ...guessed, category_source: 'typed' })
  fireEvent.click(categoryRow())
  const top = await screen.findByRole('list', { name: 'Actual' })
  fireEvent.click(top.querySelector('button')!)

  expect(
    screen.queryByRole('button', { name: 'Guardar' }),
  ).not.toBeInTheDocument()
})

const pascual = {
  ...history.entries[0],
  item_id: 'i2',
  name: 'Leche',
  brand: 'Pascual',
  own: false,
  amount: 1.79,
  purchased_at: '2026-07-25T10:00:00Z',
}
const MILKS = { id: 'en:milks', name: 'Leches' }

const lastAmount = () =>
  document.querySelector('.ficha__last-amount')?.textContent

test('the large price and the trail are this product’s, not the category’s', async () => {
  vi.mocked(getPriceHistory).mockResolvedValueOnce({
    ...history,
    category: MILKS,
    entries: [...history.entries, pascual],
  })
  renderSheet()
  await screen.findByRole('button', {
    name: /Ver el historial de la categoría Leches/,
  })
  expect(lastAmount()).toMatch(/^0,89\s€\/ud$/)
  expect(screen.getByText(/Comprado una vez/)).toBeInTheDocument()
})

test('a product with no price shows the last of the category and whose it is', async () => {
  vi.mocked(getPriceHistory).mockResolvedValueOnce({
    ...history,
    category: MILKS,
    entries: [{ ...pascual, brand: null, name: 'Leche fresca' }],
  })
  renderSheet({ price: null })
  expect(await screen.findByText('Leche fresca')).toBeInTheDocument()
  expect(lastAmount()).toMatch(/^1,79\s€\/ud$/)
})

test('purchases with no price at all leave no price block', async () => {
  vi.mocked(getPriceHistory).mockResolvedValueOnce({
    ...history,
    entries: [{ ...history.entries[0], amount: null, is_sin_precio: true }],
  })
  renderSheet({ price: null })
  expect(await screen.findByText(/Comprado una vez/)).toBeInTheDocument()
  expect(screen.queryByText('Último precio')).toBeNull()
  expect(screen.queryByRole('button', { name: /Ver el historial/ })).toBeNull()
})

test('the price block opens the history, and a dismiss comes back', async () => {
  vi.mocked(getPriceHistory).mockResolvedValueOnce({
    ...history,
    category: MILKS,
    entries: [...history.entries, pascual],
  })
  renderSheet()
  fireEvent.click(
    await screen.findByRole('button', { name: /Ver el historial/ }),
  )
  expect(
    screen.getByRole('heading', { name: 'Categoría: Leches' }),
  ).toBeInTheDocument()
  expect(screen.getByText(/^2 compras desde/)).toBeInTheDocument()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(await screen.findByText('Producto')).toBeInTheDocument()
})
