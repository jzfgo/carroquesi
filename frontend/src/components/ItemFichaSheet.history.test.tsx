import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { getPriceHistory } from '../lib/api'
import type { ItemDraft } from '../lib/itemDraft'
import type { ListItem, PriceHistoryResponse } from '../types'
import { ItemFichaSheet } from './ItemFichaSheet'

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api')>()),
  getPriceHistory: vi.fn(),
  getBarcode: vi.fn(() => Promise.reject(new Error('offline'))),
}))

vi.mock('../lib/categories', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/categories')>()),
  loadCategories: vi.fn(() => Promise.resolve([])),
}))

vi.mock('./CameraScanner', () => ({
  CameraScanner: ({ onDetect }: { onDetect: (raw: string) => void }) => (
    <button onClick={() => onDetect('8480000118325')}>Leer</button>
  ),
}))

function line(id: string, over: Partial<ListItem> = {}): ListItem {
  return {
    id,
    list_id: 'l1',
    name: 'Leche',
    quantity: null,
    purchased_quantity: null,
    brand: 'Pascual',
    stores: [],
    purchased: true,
    purchased_at: '2026-07-10T10:00:00Z',
    purchase_has_receipt: false,
    bought_by_weight: false,
    ean: null,
    price: 1,
    price_per: null,
    price_store: 'Mercadona',
    added_by: 'u1',
    created_at: '2026-07-01T09:00:00Z',
    updated_at: '2026-07-01T09:00:00Z',
    ...over,
  }
}

const RIO = line('rio', { name: 'Leche Río', brand: 'Río', price: 1.02 })
const LINES = [
  RIO,
  ...[1, 2, 3, 4, 5, 6].map((n) =>
    line(`p${n}`, {
      price: 1 + n / 10,
      purchased_at: `2026-06-${20 - n}T10:00:00Z`,
    }),
  ),
  line('free', { price: null, purchased_at: '2026-06-01T10:00:00Z' }),
]

let server: ListItem[]
let saves: [string, ItemDraft][]
let refuse: boolean

const historyOf = (lines: ListItem[]): PriceHistoryResponse => ({
  category: { id: 'en:milks', name: 'Leches' },
  store_order: ['mercadona'],
  entries: lines
    .filter((l) => l.name.startsWith('Leche'))
    .map((l) => ({
      item_id: l.id,
      name: l.name,
      brand: l.brand,
      own: l.brand === 'Río',
      amount: l.price,
      price_per: null,
      store: l.price_store,
      purchased_at: l.purchased_at,
      quantity: null,
      is_sin_precio: l.price === null,
      reduced: false,
      price_before: null,
      pack: null,
    })),
})

beforeEach(() => {
  server = LINES
  saves = []
  refuse = false
  vi.mocked(getPriceHistory).mockReset()
  vi.mocked(getPriceHistory).mockImplementation(() =>
    Promise.resolve(historyOf(server)),
  )
})

const getToken = () => Promise.resolve('t')

function Screen({
  onToast,
  onClose,
}: {
  onToast: () => void
  onClose: () => void
}) {
  const [lines, set] = useState(server)
  return (
    <>
      <button onClick={() => set(server.filter((l) => l.id !== 'p5'))}>
        Otra persona borra p5
      </button>
      <button onClick={() => set(server)}>Vuelve p5</button>
      <ItemFichaSheet
        item={lines.find((l) => l.id === 'rio')!}
        members={new Map()}
        displayStore={(raw) => raw}
        getToken={getToken}
        listId="l1"
        listItems={lines}
        onSave={async (id, patch) => {
          saves.push([id, patch])
          await Promise.resolve()
          if (refuse) return null
          server = server.map((l) =>
            l.id === id ? ({ ...l, ...patch } as ListItem) : l,
          )
          set(server)
          return server.find((l) => l.id === id)!
        }}
        onToast={onToast}
        onClose={onClose}
      />
    </>
  )
}

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const click = (name: string | RegExp) => fireEvent.click(button(name))
const back = () => fireEvent.keyDown(document, { key: 'Escape' })
const purchase = (id: string) =>
  document.querySelector<HTMLElement>(`[data-purchase="${id}"]`)!
const historyShown = () =>
  screen.findByRole('dialog', { name: 'Historial de precios' })

async function openHistory() {
  const handlers = { onToast: vi.fn(), onClose: vi.fn() }
  render(<Screen {...handlers} />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Ver el historial/ }),
  )
  fireEvent.click(screen.getByRole('radio', { name: 'Por marca' }))
  click(/^Pascual/)
  click('Ver las 7')
  return handlers
}

function visit(id: string) {
  fireEvent.click(purchase(id))
}

function rename(to: string) {
  click(/Nombre/)
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Nombre del producto' }),
    { target: { value: to } },
  )
  click('Hecho')
}

function expectSamePoint() {
  expect(screen.getByRole('radio', { name: 'Por marca' })).toBeChecked()
  expect(button(/^Pascual/)).toHaveAttribute('aria-expanded', 'true')
  expect(button('Ver menos')).toBeInTheDocument()
}

test('a purchase of another brand opens its own ficha, with no way into a second history', async () => {
  await openHistory()
  visit('p5')
  expect(screen.getByRole('dialog', { name: 'Leche' })).toBeInTheDocument()
  expect(await screen.findByText('Último precio')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Ver el historial/ })).toBeNull()
})

test('a purchase with no price opens too', async () => {
  await openHistory()
  visit('free')
  expect(button(/Precio.*Sin precio/)).toBeInTheDocument()
})

test('a clean ficha goes back to the same point, scroll and focus included', async () => {
  const { onClose } = await openHistory()
  const body = purchase('p5').closest('.modal-sheet__body')!
  body.scrollTop = 120
  visit('p5')
  body.scrollTop = 0
  back()
  await historyShown()
  expectSamePoint()
  expect(body.scrollTop).toBe(120)
  expect(purchase('p5')).toHaveFocus()
  expect(onClose).not.toHaveBeenCalled()
})

test('saving writes that line and comes back with fresh data', async () => {
  const { onToast, onClose } = await openHistory()
  visit('p5')
  rename('Leche fresca')
  click('Guardar')
  await historyShown()
  expect(saves).toEqual([['p5', { name: 'Leche fresca' }]])
  expectSamePoint()
  expect(purchase('p5')).toHaveTextContent('Leche fresca')
  expect(purchase('p5')).toHaveFocus()
  expect(onToast).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
})

test('a purchase that leaves the category says so, and focus stays in the list', async () => {
  const { onToast } = await openHistory()
  visit('p5')
  rename('Zumo')
  click('Guardar')
  await historyShown()
  expect(onToast).toHaveBeenCalledWith({ message: 'Ya no está en Leches' })
  expect(purchase('p5')).toBeNull()
  expect(button(/^Pascual/)).toHaveFocus()
})

test('a history that fails to reload keeps the old one and says it', async () => {
  const { onToast } = await openHistory()
  visit('p5')
  rename('Leche fresca')
  vi.mocked(getPriceHistory).mockRejectedValue(new Error('offline'))
  click('Guardar')
  await historyShown()
  expectSamePoint()
  expect(onToast).toHaveBeenCalledWith({
    message: 'Guardado, pero no se pudo actualizar el historial',
  })
})

test('a failed save keeps the ficha open with its changes', async () => {
  refuse = true
  await openHistory()
  visit('p5')
  rename('Leche fresca')
  click('Guardar')
  await waitFor(() => expect(button('Guardar')).toBeEnabled())
  expect(
    screen.getByRole('dialog', { name: 'Leche fresca' }),
  ).toBeInTheDocument()
})

test('leaving with changes asks, and discarding forgets them', async () => {
  await openHistory()
  visit('p5')
  rename('Leche fresca')
  back()
  expect(
    screen.getByRole('dialog', { name: '¿Descartar los cambios?' }),
  ).toBeInTheDocument()
  click('Descartar')
  await historyShown()
  expectSamePoint()
  visit('p5')
  expect(screen.getByRole('dialog', { name: 'Leche' })).toBeInTheDocument()
  expect(saves).toEqual([])
})

test('leaving an editor returns to that ficha, not to the history', async () => {
  await openHistory()
  visit('p5')
  click(/Nombre/)
  back()
  expect(screen.getByRole('dialog', { name: 'Leche' })).toBeInTheDocument()
})

test('the first ficha keeps its unsaved changes across a visit', async () => {
  render(<Screen onToast={vi.fn()} onClose={vi.fn()} />)
  await screen.findByRole('button', { name: /Ver el historial/ })
  rename('Leche Río fresca')
  click(/Ver el historial/)
  click(/^Mercadona/)
  visit('p1')
  back()
  await historyShown()
  back()
  expect(
    screen.getByRole('dialog', { name: 'Leche Río fresca' }),
  ).toBeInTheDocument()
  expect(button('Guardar')).toBeInTheDocument()
})

test('opening the same line shares its draft, and saving returns to the history', async () => {
  const { onClose } = await openHistory()
  click(/^Río/)
  visit('rio')
  expect(screen.queryByRole('button', { name: /Ver el historial/ })).toBeNull()
  rename('Leche Río fresca')
  back()
  await historyShown()
  visit('rio')
  expect(
    screen.getByRole('dialog', { name: 'Leche Río fresca' }),
  ).toBeInTheDocument()
  click('Guardar')
  await historyShown()
  expect(saves).toEqual([['rio', { name: 'Leche Río fresca' }]])
  expect(onClose).not.toHaveBeenCalled()
  back()
  expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
})

test('a line deleted while open gives way to the history', async () => {
  await openHistory()
  visit('p5')
  click('Otra persona borra p5')
  await historyShown()
  expect(purchase('p5')).toBeNull()
})

test('a scanned code and a purchase that leaves share one toast', async () => {
  const { onToast } = await openHistory()
  visit('p5')
  click('Escanear el código de barras')
  click('Leer')
  rename('Zumo')
  await waitFor(() => expect(button('Guardar')).toBeEnabled())
  click('Guardar')
  await historyShown()
  expect(onToast).toHaveBeenCalledTimes(1)
  expect(onToast).toHaveBeenCalledWith({
    lead: 'Código guardado.',
    message: 'Ya no está en Leches.',
  })
})

test('a scanned code and a history that fails to reload say «guardado» once', async () => {
  const { onToast } = await openHistory()
  visit('p5')
  click('Escanear el código de barras')
  click('Leer')
  await waitFor(() => expect(button('Guardar')).toBeEnabled())
  vi.mocked(getPriceHistory).mockRejectedValue(new Error('offline'))
  click('Guardar')
  await historyShown()
  expect(onToast).toHaveBeenCalledTimes(1)
  expect(onToast).toHaveBeenCalledWith({
    lead: 'Código guardado.',
    message: 'No se pudo actualizar el historial.',
  })
})

test('a deleted line that comes back does not reopen its ficha', async () => {
  await openHistory()
  visit('p5')
  click('Otra persona borra p5')
  await historyShown()
  click('Vuelve p5')
  expect(
    screen.getByRole('dialog', { name: 'Historial de precios' }),
  ).toBeInTheDocument()
})
