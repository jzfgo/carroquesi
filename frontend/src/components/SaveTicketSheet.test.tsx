import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { manualPurchase, patchPurchase } from '../lib/api'
import { formatFigure } from '../lib/formatPrice'
import { tripDateInput } from '../lib/itemCost'
import type { PurchaseSummary } from '../types'
import { SaveTicketSheet } from './SaveTicketSheet'
import { ADD_STORE } from './StoreSelect'

vi.mock('../lib/api', () => ({
  manualPurchase: vi.fn(() => Promise.resolve({})),
  patchPurchase: vi.fn(() => Promise.resolve({})),
}))

const getToken = () => Promise.resolve('t')

beforeEach(() => {
  vi.mocked(manualPurchase).mockResolvedValue({} as never)
})

function renderSheet(
  props: Partial<React.ComponentProps<typeof SaveTicketSheet>> = {},
) {
  const onDone = vi.fn()
  const onClose = vi.fn()
  render(
    <SaveTicketSheet
      listId="l1"
      getToken={getToken}
      storeOptions={['Mercadona', 'Lidl']}
      displayStore={(s) => s}
      onClose={onClose}
      onDone={onDone}
      showToast={vi.fn()}
      {...props}
    />,
  )
  return { onDone, onClose }
}

test('the manual submit posts {date, store, total}', async () => {
  const { onDone } = renderSheet()
  fireEvent.change(screen.getByLabelText('Tienda'), {
    target: { value: 'Mercadona' },
  })
  fireEvent.change(screen.getByPlaceholderText('0,00'), {
    target: { value: '12,40' },
  })
  fireEvent.click(screen.getByText('Guardar compra'))

  await waitFor(() => expect(manualPurchase).toHaveBeenCalled())
  const body = vi.mocked(manualPurchase).mock.calls.at(-1)![2]
  expect(body.store).toBe('Mercadona')
  expect(body.total).toBe(12.4)
  expect(body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  await waitFor(() => expect(onDone).toHaveBeenCalled())
})

test('the date defaults to today and blocks the future', () => {
  renderSheet()
  const input = screen.getByLabelText<HTMLInputElement>('Fecha')
  const today = new Date()
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  expect(input.value).toBe(iso)
  expect(input.max).toBe(iso)
})

test('a bare record posts a null store and null total', async () => {
  renderSheet({ storeOptions: [] })
  fireEvent.click(screen.getByText('Guardar compra'))
  await waitFor(() => expect(manualPurchase).toHaveBeenCalled())
  const body = vi.mocked(manualPurchase).mock.calls.at(-1)![2]
  expect(body.store).toBeNull()
  expect(body.total).toBeNull()
})

test('«+ otra» swaps content in place — not a second sheet', () => {
  renderSheet()
  fireEvent.change(screen.getByLabelText('Tienda'), {
    target: { value: ADD_STORE },
  })
  expect(screen.getByPlaceholderText('Nombre de la tienda')).toBeInTheDocument()
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  fireEvent.change(screen.getByPlaceholderText('Nombre de la tienda'), {
    target: { value: 'Ahorramás' },
  })
  fireEvent.click(screen.getByText('Usar esta tienda'))
  expect(screen.getByLabelText<HTMLSelectElement>('Tienda').value).toBe(
    'Ahorramás',
  )
})

test('the scan action shows only when onScanReceipt is wired, and calls it', () => {
  const onScanReceipt = vi.fn()
  renderSheet({ onScanReceipt })
  const scan = screen.getByText('Escanear el ticket')
  fireEvent.click(scan)
  expect(onScanReceipt).toHaveBeenCalled()
})

test('the scan action is absent when the flag is off (no onScanReceipt)', () => {
  renderSheet()
  expect(screen.queryByText('Escanear el ticket')).not.toBeInTheDocument()
})

test('an untouched form closes on dismiss, a typed one asks first', async () => {
  const { onClose } = renderSheet()
  fireEvent.change(screen.getByPlaceholderText('0,00'), {
    target: { value: '12,40' },
  })
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})

test('an untouched form closes without asking', async () => {
  const { onClose } = renderSheet()
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})

const makeTrip = (over: Partial<PurchaseSummary> = {}): PurchaseSummary => ({
  id: 'p1',
  list_id: 'l1',
  opened_at: '2026-07-21T09:00:00Z',
  tears_off_at: '2026-07-22T00:00:00Z',
  closed_at: '2026-07-21T20:00:00Z',
  store: 'Lidl',
  total: 10,
  line_count: 2,
  has_receipt: false,
  items_total: null,
  items: null,
  ...over,
})

const saveChanges = () =>
  screen.getByRole('button', { name: 'Guardar cambios' })

const typeTotal = (value: string) =>
  fireEvent.change(screen.getByPlaceholderText('0,00'), { target: { value } })

test('edit mode prefills the trip and uses its own copy', () => {
  const trip = makeTrip()
  renderSheet({ trip, onScanReceipt: vi.fn() })
  expect(
    screen.getByRole('heading', { name: 'Corregir la compra' }),
  ).toBeInTheDocument()
  expect(
    screen.getByText('Cambia la tienda, la fecha o el total'),
  ).toBeInTheDocument()
  expect(screen.getByLabelText<HTMLInputElement>('Fecha').value).toBe(
    tripDateInput(trip.opened_at),
  )
  expect(screen.getByPlaceholderText<HTMLInputElement>('0,00').value).toBe(
    formatFigure(10),
  )
  expect(screen.getByLabelText<HTMLSelectElement>('Tienda').value).toBe('Lidl')
  expect(screen.getByText('Total')).toBeInTheDocument()
  expect(screen.queryByText('Total · opcional')).not.toBeInTheDocument()
  expect(screen.queryByText('Escanear el ticket')).not.toBeInTheDocument()
})

test('edit mode keeps save disabled until a field changes', () => {
  renderSheet({ trip: makeTrip() })
  expect(saveChanges()).toBeDisabled()
  typeTotal('12,5')
  expect(saveChanges()).toBeEnabled()
})

test('edit mode sends only the changed fields', async () => {
  vi.mocked(patchPurchase).mockResolvedValue({} as never)
  const trip = makeTrip()
  const { onDone } = renderSheet({ trip })
  typeTotal('12,5')
  fireEvent.click(saveChanges())
  await waitFor(() =>
    expect(patchPurchase).toHaveBeenCalledWith(getToken, 'l1', 'p1', {
      total: 12.5,
    }),
  )
  await waitFor(() => expect(onDone).toHaveBeenCalled())
})

test('a trip store missing from the options still shows selected', async () => {
  vi.mocked(patchPurchase).mockResolvedValue({} as never)
  renderSheet({ trip: makeTrip(), storeOptions: [] })
  expect(screen.getByLabelText<HTMLSelectElement>('Tienda').value).toBe('Lidl')
  fireEvent.change(screen.getByLabelText('Fecha'), {
    target: { value: '2026-07-19' },
  })
  fireEvent.click(saveChanges())
  await waitFor(() => expect(patchPurchase).toHaveBeenCalled())
  const body = vi.mocked(patchPurchase).mock.calls.at(-1)![3]
  expect(body).toEqual({ date: '2026-07-19' })
})

test('a spelling-only store change counts as no change', () => {
  renderSheet({
    trip: makeTrip({ store: 'lidl' }),
    displayStore: (s) => (s.toLowerCase() === 'lidl' ? 'Lidl' : s),
  })
  expect(screen.getByLabelText<HTMLSelectElement>('Tienda').value).toBe('Lidl')
  expect(saveChanges()).toBeDisabled()
})

test('a store shown under a renamed display name counts as no change', async () => {
  vi.mocked(patchPurchase).mockResolvedValue({} as never)
  renderSheet({
    trip: makeTrip({ store: 'Merca' }),
    displayStore: (s) => (s === 'Merca' ? 'Mercadona' : s),
  })
  expect(screen.getByLabelText<HTMLSelectElement>('Tienda').value).toBe(
    'Mercadona',
  )
  expect(saveChanges()).toBeDisabled()
  typeTotal('11')
  fireEvent.click(saveChanges())
  await waitFor(() => expect(patchPurchase).toHaveBeenCalled())
  expect(vi.mocked(patchPurchase).mock.calls.at(-1)![3]).toEqual({ total: 11 })
})

test('an emptied or unreadable total blocks saving when the trip has one', () => {
  renderSheet({ trip: makeTrip() })
  typeTotal('')
  expect(saveChanges()).toBeDisabled()
  typeTotal('abc')
  expect(saveChanges()).toBeDisabled()
})

test('a trip without a total keeps the optional label and may stay empty', async () => {
  vi.mocked(patchPurchase).mockResolvedValue({} as never)
  renderSheet({ trip: makeTrip({ total: null }) })
  expect(screen.getByText('Total · opcional')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Fecha'), {
    target: { value: '2026-07-19' },
  })
  fireEvent.click(saveChanges())
  await waitFor(() => expect(patchPurchase).toHaveBeenCalled())
  const body = vi.mocked(patchPurchase).mock.calls.at(-1)![3]
  expect(body).not.toHaveProperty('total')
})

test('the discard guard fires only on a difference', async () => {
  const untouched = renderSheet({ trip: makeTrip() })
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(untouched.onClose).toHaveBeenCalled())
})

test('a changed correction asks before discarding', async () => {
  const { onClose } = renderSheet({ trip: makeTrip() })
  typeTotal('11')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})

test('a failed correction shows its own toast', async () => {
  vi.mocked(patchPurchase).mockRejectedValue(new Error('boom'))
  const showToast = vi.fn()
  renderSheet({ trip: makeTrip(), showToast })
  typeTotal('11')
  fireEvent.click(saveChanges())
  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith('No se pudo guardar el cambio'),
  )
})

test('the new-store subsheet returns to «Corregir la compra»', () => {
  renderSheet({ trip: makeTrip() })
  fireEvent.change(screen.getByLabelText('Tienda'), {
    target: { value: ADD_STORE },
  })
  expect(
    screen.getByRole('button', { name: 'Corregir la compra' }),
  ).toBeInTheDocument()
})

test('a picked store under a renamed display name sends its raw spelling', async () => {
  vi.mocked(patchPurchase).mockResolvedValue({} as never)
  renderSheet({
    trip: makeTrip({ store: 'Lidl' }),
    storeOptions: ['Lidl', 'Merca'],
    displayStore: (s) => (s === 'Merca' ? 'Mercadona' : s),
  })
  fireEvent.change(screen.getByLabelText('Tienda'), {
    target: { value: 'Mercadona' },
  })
  fireEvent.click(saveChanges())
  await waitFor(() => expect(patchPurchase).toHaveBeenCalled())
  expect(vi.mocked(patchPurchase).mock.calls.at(-1)![3]).toEqual({
    store: 'Merca',
  })
})

test('a manual save sends a renamed store by its raw spelling', async () => {
  renderSheet({
    storeOptions: ['Merca'],
    displayStore: (s) => (s === 'Merca' ? 'Mercadona' : s),
  })
  fireEvent.change(screen.getByLabelText('Tienda'), {
    target: { value: 'Mercadona' },
  })
  fireEvent.click(screen.getByText('Guardar compra'))
  await waitFor(() => expect(manualPurchase).toHaveBeenCalled())
  expect(vi.mocked(manualPurchase).mock.calls.at(-1)![2].store).toBe('Merca')
})

test('a total with sub-cent digits reads as unchanged when the sheet opens', () => {
  renderSheet({ trip: makeTrip({ total: 12.345 }) })
  expect(saveChanges()).toBeDisabled()
})
