import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ApiError, manualPurchase } from '../lib/api'
import { ReceiptIllegibleSheet } from './ReceiptIllegibleSheet'

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>()
  return {
    ...actual,
    manualPurchase: vi.fn(() => Promise.resolve({})),
  }
})

const getToken = () => Promise.resolve('t')

beforeEach(() => {
  vi.mocked(manualPurchase).mockResolvedValue({} as never)
})

function renderSheet(
  props: Partial<React.ComponentProps<typeof ReceiptIllegibleSheet>> = {},
) {
  const onDone = vi.fn()
  const onClose = vi.fn()
  const onDiscard = vi.fn()
  const onRetakePhoto = vi.fn()
  render(
    <ReceiptIllegibleSheet
      listId="l1"
      getToken={getToken}
      scanId="scan-1"
      rescuedStore="Carrefour"
      rescuedDate="2026-07-26"
      rescuedTotal={41.6}
      storeOptions={['Mercadona', 'Lidl']}
      displayStore={(s) => s}
      onClose={onClose}
      onDone={onDone}
      onDiscard={onDiscard}
      onRetakePhoto={onRetakePhoto}
      showToast={vi.fn()}
      {...props}
    />,
  )
  return { onDone, onClose, onDiscard, onRetakePhoto }
}

test('seeds the rescued store, date and total, all editable', () => {
  renderSheet()
  expect(screen.getByRole('button', { name: /Carrefour/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /41,60/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /jul/ })).toBeInTheDocument()
})

test('an untouched rescue still asks before a dismiss gesture drops it', () => {
  const { onClose } = renderSheet()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  expect(
    screen.getByRole('dialog', { name: '¿Descartar los cambios?' }),
  ).toBeInTheDocument()
})

test('offers the three actions and the three failure-time tips', () => {
  renderSheet()
  expect(screen.getByText('Repetir la foto')).toBeInTheDocument()
  expect(
    screen.getByText('Guardar solo la tienda y el total'),
  ).toBeInTheDocument()
  expect(screen.getByText('Descartar')).toBeInTheDocument()

  expect(
    screen.getByText('Sobre una superficie lisa y con luz de frente'),
  ).toBeInTheDocument()
  expect(
    screen.getByText('Que quepa entero, del encabezado al total'),
  ).toBeInTheDocument()
  expect(
    screen.getByText('Evita reflejos y sombras sobre el papel'),
  ).toBeInTheDocument()
})

test('«Guardar solo la tienda y el total» posts {date, store, total} with edits', async () => {
  const { onDone } = renderSheet()

  fireEvent.click(screen.getByRole('button', { name: /41,60/ }))
  fireEvent.change(screen.getByPlaceholderText('0,00'), {
    target: { value: '9,99' },
  })

  fireEvent.click(screen.getByRole('button', { name: /Carrefour/ }))
  fireEvent.change(screen.getByPlaceholderText('Nombre de la tienda'), {
    target: { value: 'Lidl' },
  })

  fireEvent.click(screen.getByText('Guardar solo la tienda y el total'))

  await waitFor(() => expect(manualPurchase).toHaveBeenCalled())
  const body = vi.mocked(manualPurchase).mock.calls.at(-1)![2]
  expect(body.store).toBe('Lidl')
  expect(body.total).toBe(9.99)
  expect(body.date).toBe('2026-07-26')
  expect(body.scan_id).toBe('scan-1')
  await waitFor(() => expect(onDone).toHaveBeenCalled())
})

test('the subtitle promises the photo only when a scan holds it', () => {
  renderSheet()
  expect(
    screen.getByText(
      'Se distinguen la tienda y el total; la foto se guarda con la compra',
    ),
  ).toBeInTheDocument()
})

test('without a stored scan the save carries no scan_id and promises no photo', async () => {
  renderSheet({ scanId: null })
  expect(
    screen.getByText('Se distinguen la tienda y el total, nada más'),
  ).toBeInTheDocument()

  fireEvent.click(screen.getByText('Guardar solo la tienda y el total'))

  await waitFor(() => expect(manualPurchase).toHaveBeenCalled())
  expect(vi.mocked(manualPurchase).mock.calls.at(-1)![2].scan_id).toBeNull()
})

test('a four-figure rescued total round-trips whole through its grouping dot', async () => {
  const { onDone } = renderSheet({ rescuedTotal: 1234.5 })
  expect(screen.getByRole('button', { name: /1\.234,50/ })).toBeInTheDocument()
  fireEvent.click(screen.getByText('Guardar solo la tienda y el total'))

  await waitFor(() => expect(manualPurchase).toHaveBeenCalled())
  const body = vi.mocked(manualPurchase).mock.calls.at(-1)![2]
  expect(body.total).toBe(1234.5)
  await waitFor(() => expect(onDone).toHaveBeenCalled())
})

test('a null rescue posts a null store and null total, dated today', async () => {
  const { onDone } = renderSheet({
    rescuedStore: null,
    rescuedDate: null,
    rescuedTotal: null,
  })
  fireEvent.click(screen.getByText('Guardar solo la tienda y el total'))

  await waitFor(() => expect(manualPurchase).toHaveBeenCalled())
  const body = vi.mocked(manualPurchase).mock.calls.at(-1)![2]
  expect(body.store).toBeNull()
  expect(body.total).toBeNull()
  expect(body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  await waitFor(() => expect(onDone).toHaveBeenCalled())
})

test('a failed save keeps the sheet open with the figures and says so', async () => {
  vi.mocked(manualPurchase).mockRejectedValueOnce(new Error('500'))
  const showToast = vi.fn()
  const { onDone } = renderSheet({ showToast })

  fireEvent.click(screen.getByText('Guardar solo la tienda y el total'))

  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith('No se pudo guardar la compra'),
  )
  expect(onDone).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: /41,60/ })).toBeInTheDocument()
})

test('a 409 treats the save as already saved and finishes without an error toast', async () => {
  vi.mocked(manualPurchase).mockRejectedValueOnce(
    new ApiError(409, JSON.stringify({ detail: 'scan_already_linked' })),
  )
  const showToast = vi.fn()
  const { onDone } = renderSheet({ showToast })

  fireEvent.click(screen.getByText('Guardar solo la tienda y el total'))

  await waitFor(() => expect(onDone).toHaveBeenCalledWith(true))
  expect(showToast).not.toHaveBeenCalled()
})

test('a 409 with another detail keeps the sheet open and shows the error toast', async () => {
  vi.mocked(manualPurchase).mockRejectedValueOnce(
    new ApiError(409, JSON.stringify({ detail: 'other_conflict' })),
  )
  const showToast = vi.fn()
  const { onDone } = renderSheet({ showToast })

  fireEvent.click(screen.getByText('Guardar solo la tienda y el total'))

  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith('No se pudo guardar la compra'),
  )
  expect(onDone).not.toHaveBeenCalled()
})

test('a non-409 ApiError still keeps the sheet open and shows the error toast', async () => {
  vi.mocked(manualPurchase).mockRejectedValueOnce(
    new ApiError(500, 'Internal Server Error'),
  )
  const showToast = vi.fn()
  const { onDone } = renderSheet({ showToast })

  fireEvent.click(screen.getByText('Guardar solo la tienda y el total'))

  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith('No se pudo guardar la compra'),
  )
  expect(onDone).not.toHaveBeenCalled()
})

test('«Descartar» exits without saving; «Repetir la foto» reopens the picker', () => {
  const { onDiscard, onRetakePhoto } = renderSheet()

  fireEvent.click(screen.getByText('Descartar'))
  expect(onDiscard).toHaveBeenCalled()

  fireEvent.click(screen.getByText('Repetir la foto'))
  expect(onRetakePhoto).toHaveBeenCalled()

  expect(manualPurchase).not.toHaveBeenCalled()
})
