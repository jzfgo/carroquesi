import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { tripDateLabel } from '../lib/itemCost'
import type { ListItem, PurchaseSummary } from '../types'
import { TripCard } from './TripCard'

const PAST = '2026-07-21T09:00:00'

const makeTrip = (over: Partial<PurchaseSummary> = {}): PurchaseSummary => ({
  id: 'p1',
  list_id: 'l1',
  opened_at: PAST,
  tears_off_at: '2026-07-22T00:00:00',
  closed_at: '2026-07-21T20:00:00',
  store: 'Mercadona',
  total: 8.13,
  line_count: 2,
  has_receipt: false,
  items_total: null,
  items: null,
  ...over,
})

const makeLine = (over: Partial<ListItem> = {}): ListItem => ({
  id: 'i1',
  list_id: 'l1',
  name: 'Yogur natural',
  quantity: '1',
  purchased_quantity: null,
  brand: null,
  stores: [],
  purchased: true,
  purchased_at: PAST,
  purchase_has_receipt: false,
  bought_by_weight: false,
  purchase_ends_at: '2026-07-21T20:00:00',
  ean: null,
  price: 1.9,
  price_per: null,
  price_store: null,
  added_by: 'u1',
  created_at: '',
  updated_at: '',
  ...over,
})

const noItems = () => Promise.resolve([])

test('folded closed trip shows store · date, the total and a down-chevron', () => {
  const trip = makeTrip()
  const { container } = render(<TripCard trip={trip} loadItems={noItems} />)
  const label = screen.getByText(
    `${trip.store} · ${tripDateLabel(trip.opened_at, false)}`,
  )
  expect(label).toBeInTheDocument()
  expect(screen.getByText('8,13 €')).toBeInTheDocument()
  expect(screen.queryByText(/líneas?/)).not.toBeInTheDocument()
  expect(container.querySelector('.trip-card__chevron')).toBeInTheDocument()
  expect(container.querySelector('.item-card')).not.toBeInTheDocument()
})

test('an empty closed record (no lines) shows the total but no chevron — nothing to unfold', () => {
  const loadItems = vi.fn(() => Promise.resolve([] as ListItem[]))
  const trip = makeTrip({ line_count: 0, total: 41.6 })
  const { container } = render(
    <TripCard trip={trip} defaultExpanded loadItems={loadItems} />,
  )
  expect(screen.getByText('41,60 €')).toBeInTheDocument()
  expect(container.querySelector('.trip-card__chevron')).not.toBeInTheDocument()
  expect(container.querySelector('.trip-card__toggle')).not.toBeInTheDocument()
  expect(loadItems).not.toHaveBeenCalled()
})

test('a proto-ticket (closed_at null) shows «Sin tienda», the date, and the seal — no total', () => {
  const trip = makeTrip({ closed_at: null, store: null, total: null })
  render(<TripCard trip={trip} defaultExpanded loadItems={noItems} />)
  expect(
    screen.getByText(`Sin tienda · ${tripDateLabel(trip.opened_at, true)}`),
  ).toBeInTheDocument()
  expect(screen.getByText('Cerrar compra')).toBeInTheDocument()
  expect(screen.queryByText(/€/)).not.toBeInTheDocument()
})

test('a folded proto shows the compact seal badge, not the full «Cerrar compra»', () => {
  const trip = makeTrip({ closed_at: null, store: null, total: null })
  render(<TripCard trip={trip} loadItems={noItems} />)
  expect(screen.getByLabelText('Sin cerrar')).toBeInTheDocument()
  expect(screen.queryByText('Cerrar compra')).not.toBeInTheDocument()
})

test('a folded proto with priced lines shows both the provisional «≈ total» and the seal badge', () => {
  const trip = makeTrip({ closed_at: null, total: null, items_total: 12.4 })
  render(<TripCard trip={trip} loadItems={noItems} />)
  expect(screen.getByText(/≈\s*12,40\s*€/)).toBeInTheDocument()
  expect(screen.getByLabelText('Sin cerrar')).toBeInTheDocument()
})

test('expanding a folded trip lazy-loads its lines', async () => {
  const loadItems = vi.fn(() => Promise.resolve([makeLine()]))
  render(<TripCard trip={makeTrip()} loadItems={loadItems} />)
  expect(loadItems).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { expanded: false }))
  await waitFor(() =>
    expect(screen.getByText('Yogur natural')).toBeInTheDocument(),
  )
  expect(loadItems).toHaveBeenCalledWith('p1')
})

test('the latest trip opens expanded and loads on mount', async () => {
  const loadItems = vi.fn(() => Promise.resolve([makeLine()]))
  render(<TripCard trip={makeTrip()} defaultExpanded loadItems={loadItems} />)
  await waitFor(() => expect(loadItems).toHaveBeenCalledWith('p1'))
})

test('the rebuy disc re-buys the line from its own trip', async () => {
  const onRebuy = vi.fn()
  render(
    <TripCard
      trip={makeTrip()}
      defaultExpanded
      loadItems={() => Promise.resolve([makeLine({ id: 'milk' })])}
      onRebuy={onRebuy}
    />,
  )
  const disc = await screen.findByRole('button', { name: /volver a comprar/i })
  fireEvent.click(disc)
  expect(onRebuy).toHaveBeenCalledWith('p1', 'milk')
})

test('a sin-precio line leaves the amount column blank — no dash', async () => {
  render(
    <TripCard
      trip={makeTrip({ closed_at: null, store: null, total: null })}
      defaultExpanded
      loadItems={() => Promise.resolve([makeLine({ price: null })])}
    />,
  )
  await screen.findByText('Yogur natural')
  expect(document.querySelector('.item-card__amount')).not.toBeInTheDocument()
})

test('search mode is force-expanded, shows only the matching lines and «N de M»', () => {
  const { container } = render(
    <TripCard
      trip={makeTrip({ line_count: 9 })}
      loadItems={noItems}
      matchingLines={[makeLine({ id: 'm', name: 'Leche entera' })]}
    />,
  )
  expect(screen.getByText('Leche entera')).toBeInTheDocument()
  expect(screen.getByText('1 de 9')).toBeInTheDocument()
  expect(screen.queryByText('8,13 €')).not.toBeInTheDocument()
  expect(container.querySelector('.trip-card__chevron')).not.toBeInTheDocument()
})

test('search mode renders nothing for a trip with zero matches', () => {
  const { container } = render(
    <TripCard trip={makeTrip()} loadItems={noItems} matchingLines={[]} />,
  )
  expect(container.firstChild).toBeNull()
})

test('search mode keeps the re-buy disc on a matched line', async () => {
  const onRebuy = vi.fn()
  render(
    <TripCard
      trip={makeTrip()}
      loadItems={noItems}
      matchingLines={[makeLine({ id: 'milk' })]}
      onRebuy={onRebuy}
    />,
  )
  const disc = await screen.findByRole('button', { name: /volver a comprar/i })
  fireEvent.click(disc)
  expect(onRebuy).toHaveBeenCalledWith('p1', 'milk')
})

const scan = (over = {}) => ({
  id: 's1',
  store: 'Mercadona',
  receipt_at: '2026-07-21',
  receipt_total: 8.13,
  has_file: true,
  file_content_type: 'image/jpeg',
  file_pages: null,
  created_at: '2026-07-21T20:00:00',
  ...over,
})

const thumbUrl = () => ({ url: 'https://storage.example/signed-thumb' })

test('stored paper shows to a member without the scan capability', async () => {
  const loadScans = vi.fn(async () => [scan()])
  const loadThumbUrl = vi.fn(async () => thumbUrl())
  const { container } = render(
    <TripCard
      trip={makeTrip({ has_receipt: true })}
      loadItems={noItems}
      loadReceiptScans={loadScans}
      loadReceiptThumbUrl={loadThumbUrl}
    />,
  )
  await waitFor(() =>
    expect(container.querySelector('.trip-thumb--solid')).toBeInTheDocument(),
  )
  expect(screen.getByText('Ticket guardado')).toBeInTheDocument()
})

test('without the scan capability an empty record draws no hole', () => {
  const loadScans = vi.fn(async () => [scan()])
  const { container } = render(
    <TripCard
      trip={makeTrip()}
      loadItems={noItems}
      loadReceiptScans={loadScans}
    />,
  )
  expect(container.querySelector('.trip-thumb')).not.toBeInTheDocument()
  expect(screen.queryByText('Sin ticket · escanéalo')).not.toBeInTheDocument()
  expect(loadScans).not.toHaveBeenCalled()
})

test('a file-less scan settles to no hole without the scan capability', async () => {
  const loadScans = vi.fn(async () => [scan({ has_file: false })])
  const { container } = render(
    <TripCard
      trip={makeTrip({ has_receipt: true })}
      loadItems={noItems}
      loadReceiptScans={loadScans}
    />,
  )
  await waitFor(() =>
    expect(container.querySelector('.trip-thumb')).not.toBeInTheDocument(),
  )
  expect(loadScans).toHaveBeenCalled()
  expect(screen.queryByText('Sin ticket · escanéalo')).not.toBeInTheDocument()
})

test('has_receipt=false renders the dashed hole with zero fetches', () => {
  const loadScans = vi.fn(async () => [scan()])
  const { container } = render(
    <TripCard
      trip={makeTrip()}
      loadItems={noItems}
      receiptScan
      loadReceiptScans={loadScans}
    />,
  )
  expect(container.querySelector('.trip-thumb--empty')).toBeInTheDocument()
  expect(screen.getByText('Sin ticket · escanéalo')).toBeInTheDocument()
  expect(loadScans).not.toHaveBeenCalled()
})

test('the dashed hole launches a scan aimed at this purchase', () => {
  const onScanReceipt = vi.fn()
  render(
    <TripCard
      trip={makeTrip()}
      loadItems={noItems}
      receiptScan
      onScanReceipt={onScanReceipt}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Escanear el ticket' }))
  expect(onScanReceipt).toHaveBeenCalledWith({
    purchaseId: 'p1',
    store: 'Mercadona',
    date: '2026-07-21',
    total: 8.13,
  })
})

test('a fresh trip object for the same card drops the cached lines and re-reads', async () => {
  const loadItems = vi.fn<(id: string) => Promise<ListItem[]>>()
  loadItems.mockResolvedValueOnce([makeLine()])
  loadItems.mockResolvedValueOnce([
    makeLine(),
    makeLine({ id: 'i2', name: 'Chicles' }),
  ])
  const { rerender } = render(
    <TripCard trip={makeTrip()} defaultExpanded loadItems={loadItems} />,
  )
  await screen.findByText('Yogur natural')
  rerender(<TripCard trip={makeTrip()} defaultExpanded loadItems={loadItems} />)
  await screen.findByText('Chicles')
  expect(loadItems).toHaveBeenCalledTimes(2)
})

test('a stored image renders the server-made miniature, never the original', async () => {
  const loadScans = vi.fn(async () => [scan()])
  const loadThumbUrl = vi.fn(async () => thumbUrl())
  const loadFileUrl = vi.fn(async () => ({
    url: 'https://storage.example/signed-original',
    content_type: 'image/jpeg',
    pages: null,
  }))
  const { container } = render(
    <TripCard
      trip={makeTrip({ has_receipt: true })}
      loadItems={noItems}
      receiptScan
      loadReceiptScans={loadScans}
      loadReceiptThumbUrl={loadThumbUrl}
      loadReceiptFileUrl={loadFileUrl}
    />,
  )
  await waitFor(() =>
    expect(container.querySelector('.trip-thumb__img')).toBeInTheDocument(),
  )
  expect(container.querySelector('.trip-thumb__img')).toHaveAttribute(
    'src',
    'https://storage.example/signed-thumb',
  )
  expect(screen.getByText('Ticket guardado')).toBeInTheDocument()
  expect(loadThumbUrl).toHaveBeenCalledWith('s1')
  expect(loadFileUrl).not.toHaveBeenCalled()
})

test('a stored receipt that cannot open says so', async () => {
  const onReceiptError = vi.fn()
  render(
    <TripCard
      trip={makeTrip({ has_receipt: true })}
      loadItems={noItems}
      receiptScan
      loadReceiptScans={vi.fn(async () => [scan()])}
      loadReceiptThumbUrl={vi.fn(async () => thumbUrl())}
      loadReceiptFileUrl={vi.fn(async () => {
        throw new Error('offline')
      })}
      onReceiptError={onReceiptError}
    />,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Ver el ticket' }))
  await waitFor(() => expect(onReceiptError).toHaveBeenCalledOnce())
})

test('several scans with files: the latest wins', async () => {
  const loadScans = vi.fn(async () => [
    scan({ id: 'old' }),
    scan({ id: 'newest' }),
  ])
  const loadThumbUrl = vi.fn(async () => thumbUrl())
  render(
    <TripCard
      trip={makeTrip({ has_receipt: true })}
      loadItems={noItems}
      receiptScan
      loadReceiptScans={loadScans}
      loadReceiptThumbUrl={loadThumbUrl}
    />,
  )
  await waitFor(() => expect(loadThumbUrl).toHaveBeenCalledWith('newest'))
})

test('a PDF renders the icon box with its page count, no URL fetch', async () => {
  const loadScans = vi.fn(async () => [
    scan({ file_content_type: 'application/pdf', file_pages: 3 }),
  ])
  const loadThumbUrl = vi.fn(async () => thumbUrl())
  const { container } = render(
    <TripCard
      trip={makeTrip({ has_receipt: true })}
      loadItems={noItems}
      receiptScan
      loadReceiptScans={loadScans}
      loadReceiptThumbUrl={loadThumbUrl}
    />,
  )
  await waitFor(() =>
    expect(container.querySelector('.trip-thumb__pages')).toHaveTextContent(
      '3',
    ),
  )
  expect(container.querySelector('.trip-thumb--solid')).toBeInTheDocument()
  expect(loadThumbUrl).not.toHaveBeenCalled()
})

test('a PDF whose page count was never read is still a PDF', async () => {
  const loadScans = vi.fn(async () => [
    scan({ file_content_type: 'application/pdf', file_pages: null }),
  ])
  const loadThumbUrl = vi.fn(async () => thumbUrl())
  const { container } = render(
    <TripCard
      trip={makeTrip({ has_receipt: true })}
      loadItems={noItems}
      receiptScan
      loadReceiptScans={loadScans}
      loadReceiptThumbUrl={loadThumbUrl}
    />,
  )
  await waitFor(() =>
    expect(container.querySelector('.trip-thumb--solid')).toBeInTheDocument(),
  )
  expect(loadThumbUrl).not.toHaveBeenCalled()
})

test('a reconciled scan without a file settles to the dashed hole', async () => {
  const loadScans = vi.fn(async () => [scan({ has_file: false })])
  const { container } = render(
    <TripCard
      trip={makeTrip({ has_receipt: true })}
      loadItems={noItems}
      receiptScan
      loadReceiptScans={loadScans}
    />,
  )
  await waitFor(() =>
    expect(container.querySelector('.trip-thumb--empty')).toBeInTheDocument(),
  )
})

test('a proto card never shows the hole', () => {
  const { container } = render(
    <TripCard
      trip={makeTrip({ closed_at: null })}
      loadItems={noItems}
      receiptScan
    />,
  )
  expect(container.querySelector('.trip-thumb')).not.toBeInTheDocument()
})

test('a broken miniature falls back to the icon box', async () => {
  const loadScans = vi.fn(async () => [scan()])
  const loadThumbUrl = vi.fn(async () => thumbUrl())
  const { container } = render(
    <TripCard
      trip={makeTrip({ has_receipt: true })}
      loadItems={noItems}
      receiptScan
      loadReceiptScans={loadScans}
      loadReceiptThumbUrl={loadThumbUrl}
    />,
  )
  await waitFor(() =>
    expect(container.querySelector('.trip-thumb__img')).toBeInTheDocument(),
  )
  fireEvent.error(container.querySelector('.trip-thumb__img')!)
  expect(container.querySelector('.trip-thumb__img')).not.toBeInTheDocument()
  expect(container.querySelector('.trip-thumb--solid')).toBeInTheDocument()
})

const pencil = () =>
  screen.queryByRole('button', { name: 'Corregir la compra' })

test('shows no pencil while a closed trip is collapsed', () => {
  render(<TripCard trip={makeTrip()} loadItems={noItems} onCorrect={vi.fn()} />)
  expect(pencil()).not.toBeInTheDocument()
})

test('shows the pencil in place of the chevron once expanded, and passes the trip', async () => {
  const onCorrect = vi.fn()
  const trip = makeTrip()
  const { container } = render(
    <TripCard trip={trip} loadItems={noItems} onCorrect={onCorrect} />,
  )
  fireEvent.click(screen.getByRole('button', { expanded: false }))
  await waitFor(() =>
    expect(
      container.querySelector('.trip-card__chevron'),
    ).not.toBeInTheDocument(),
  )
  fireEvent.click(pencil()!)
  expect(onCorrect).toHaveBeenCalledWith(trip)
})

test('always shows the pencil on a closed trip with no lines', () => {
  render(
    <TripCard
      trip={makeTrip({ line_count: 0 })}
      loadItems={noItems}
      onCorrect={vi.fn()}
    />,
  )
  expect(pencil()).toBeInTheDocument()
})

test('never shows the pencil on an open trip', () => {
  render(
    <TripCard
      trip={makeTrip({ closed_at: null })}
      defaultExpanded
      loadItems={noItems}
      onCorrect={vi.fn()}
    />,
  )
  expect(pencil()).not.toBeInTheDocument()
})

test('never shows the pencil on a search result', () => {
  render(
    <TripCard
      trip={makeTrip()}
      loadItems={noItems}
      matchingLines={[makeLine()]}
      onCorrect={vi.fn()}
    />,
  )
  expect(pencil()).not.toBeInTheDocument()
})

test('shows no pencil without onCorrect', () => {
  render(<TripCard trip={makeTrip()} defaultExpanded loadItems={noItems} />)
  expect(pencil()).not.toBeInTheDocument()
})

function stallTransitions() {
  class StalledTransition {
    finished = new Promise(() => {})
  }
  vi.stubGlobal('CSSTransition', StalledTransition)
  Object.defineProperty(Element.prototype, 'getAnimations', {
    configurable: true,
    value: () => [new StalledTransition()],
  })
  return () => {
    Reflect.deleteProperty(Element.prototype, 'getAnimations')
    vi.unstubAllGlobals()
  }
}

test('a fold whose transitions never finish still unmounts, and is inert meanwhile', async () => {
  vi.useFakeTimers()
  const restore = stallTransitions()
  try {
    const { container } = render(
      <TripCard
        trip={makeTrip({ items: [makeLine()] })}
        defaultExpanded
        loadItems={noItems}
        onCorrect={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { expanded: true }))
    const fold = container.querySelector('.trip-card__fold')
    expect(fold).toHaveAttribute('inert')
    expect(pencil()).toHaveAttribute('inert')
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(container.querySelector('.trip-card__fold')).not.toBeInTheDocument()
    expect(container.querySelector('.trip-card--closing')).toBeNull()
  } finally {
    restore()
    vi.useRealTimers()
  }
})

test('a load that never answers does not leave the card opening', async () => {
  vi.useFakeTimers()
  try {
    const { container } = render(
      <TripCard trip={makeTrip()} loadItems={() => new Promise(() => {})} />,
    )
    fireEvent.click(screen.getByRole('button', { expanded: false }))
    expect(container.querySelector('.trip-card--opening')).not.toBeNull()
    expect(container.querySelector('.trip-card__folded')).toHaveAttribute(
      'inert',
    )
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(container.querySelector('.trip-card--opening')).toBeNull()
    expect(container.querySelector('.trip-card__folded')).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

test('hides lines whose ids are in committingDeleteIds', () => {
  const a = makeLine({ id: 'i1', name: 'Yogur natural' })
  const b = makeLine({ id: 'i2', name: 'Pan integral' })
  render(
    <TripCard
      trip={makeTrip({ items: [a, b] })}
      defaultExpanded
      loadItems={noItems}
      committingDeleteIds={new Set(['i1'])}
    />,
  )
  expect(screen.queryByText('Yogur natural')).not.toBeInTheDocument()
  expect(screen.getByText('Pan integral')).toBeInTheDocument()
})

test('passes line menu, pending delete, and undo actions to each ticket line', () => {
  const a = makeLine({ id: 'i1', name: 'Yogur natural' })
  const b = makeLine({ id: 'i2', name: 'Pan integral' })
  const onOpenLineMenu = vi.fn()
  const onUndoDeleteLine = vi.fn()
  render(
    <TripCard
      trip={makeTrip({ id: 'p9', items: [a, b] })}
      defaultExpanded
      loadItems={noItems}
      onOpenLineMenu={onOpenLineMenu}
      pendingDeleteIds={new Set(['i2'])}
      onUndoDeleteLine={onUndoDeleteLine}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
  expect(onOpenLineMenu).toHaveBeenCalledWith('p9', a)

  fireEvent.click(
    screen.getByRole('button', {
      name: /deshacer eliminación de pan integral/i,
    }),
  )
  expect(onUndoDeleteLine).toHaveBeenCalledWith('i2')
})

test('collapses the whole proto-ticket when its only line is collapsing or committing', () => {
  const only = makeLine({ id: 'i1', name: 'Yogur natural' })
  const { container, rerender } = render(
    <TripCard
      trip={makeTrip({ closed_at: null, total: null, items: [only] })}
      defaultExpanded
      loadItems={noItems}
      collapsingDeleteIds={new Set(['i1'])}
    />,
  )
  expect(container.querySelector('.trip-card-wrap')).toHaveClass(
    'trip-card-wrap--collapsing',
  )

  rerender(
    <TripCard
      trip={makeTrip({ closed_at: null, total: null, items: [only] })}
      defaultExpanded
      loadItems={noItems}
      committingDeleteIds={new Set(['i1'])}
    />,
  )
  expect(container.querySelector('.trip-card-wrap')).toHaveClass(
    'trip-card-wrap--collapsing',
  )
})

test('does not collapse a closed trip when its only line is collapsing', () => {
  const only = makeLine({ id: 'i1', name: 'Yogur natural' })
  const { container } = render(
    <TripCard
      trip={makeTrip({ items: [only] })}
      defaultExpanded
      loadItems={noItems}
      collapsingDeleteIds={new Set(['i1'])}
    />,
  )
  expect(container.querySelector('.trip-card-wrap')).not.toHaveClass(
    'trip-card-wrap--collapsing',
  )
})

test('a refreshed trip without lines keeps the old ones until the new ones land', async () => {
  let land: (lines: ListItem[]) => void = () => {}
  const loadItems = vi.fn(
    () => new Promise<ListItem[]>((resolve) => (land = resolve)),
  )
  const { rerender } = render(
    <TripCard
      trip={makeTrip({ items: [makeLine()] })}
      defaultExpanded
      loadItems={loadItems}
    />,
  )
  expect(loadItems).not.toHaveBeenCalled()

  rerender(
    <TripCard
      trip={makeTrip({ items: null })}
      defaultExpanded
      loadItems={loadItems}
    />,
  )
  expect(screen.getByText('Yogur natural')).toBeInTheDocument()
  expect(loadItems).toHaveBeenCalledTimes(1)

  await act(async () => land([makeLine({ name: 'Yogur griego' })]))
  expect(screen.getByText('Yogur griego')).toBeInTheDocument()
  expect(screen.queryByText('Yogur natural')).not.toBeInTheDocument()
})
