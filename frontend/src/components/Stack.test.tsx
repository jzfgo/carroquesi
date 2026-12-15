import { act, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { getPurchaseItems, getPurchases, searchPurchases } from '../lib/api'
import type {
  ListItem,
  PurchasePage,
  PurchaseSearchTrip,
  PurchaseSummary,
} from '../types'
import { Stack, type StackHandle } from './Stack'

vi.mock('../lib/api', () => ({
  getPurchases: vi.fn(),
  getPurchaseItems: vi.fn(),
  searchPurchases: vi.fn(),
}))

const getToken = () => Promise.resolve('t')

let ioCallback: IntersectionObserverCallback | null = null
class MockIO {
  constructor(cb: IntersectionObserverCallback) {
    ioCallback = cb
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
  root = null
  rootMargin = ''
  thresholds = []
}

beforeEach(() => {
  ioCallback = null
  vi.stubGlobal('IntersectionObserver', MockIO)
  vi.mocked(getPurchaseItems).mockResolvedValue([])
})

const trip = (
  id: string,
  over: Partial<PurchaseSummary> = {},
): PurchaseSummary => ({
  id,
  list_id: 'l1',
  opened_at: '2026-07-20T09:00:00',
  tears_off_at: '2026-07-21T00:00:00',
  closed_at: '2026-07-20T20:00:00',
  store: `Store ${id}`,
  total: 10,
  line_count: 3,
  has_receipt: false,
  items_total: null,
  items: null,
  ...over,
})

const page = (purchases: PurchaseSummary[], total: number): PurchasePage => ({
  purchases,
  total,
})

const line = (id: string, name: string): ListItem =>
  ({
    id,
    list_id: 'l1',
    name,
    quantity: '1',
    purchased_quantity: null,
    brand: null,
    stores: [],
    purchased: true,
    purchased_at: '2026-07-20T09:00:00',
    purchase_has_receipt: false,
    bought_by_weight: false,
    purchase_ends_at: '2026-07-20T20:00:00',
    ean: null,
    price: 1.9,
    price_per: null,
    price_store: null,
    added_by: 'u1',
    created_at: '',
    updated_at: '',
  }) as ListItem

const searchTrip = (
  id: string,
  lines: ListItem[],
  over: Partial<PurchaseSummary> = {},
): PurchaseSearchTrip => ({
  trip: trip(id, over),
  lines,
})

function renderStack() {
  return render(<Stack listId="l1" getToken={getToken} />)
}

test('empty stack shows only the always-present save-ticket door', async () => {
  vi.mocked(getPurchases).mockResolvedValue(page([], 0))
  renderStack()
  await waitFor(() =>
    expect(screen.getByText('Guardar un ticket')).toBeInTheDocument(),
  )
  expect(screen.queryByText('Compras anteriores')).not.toBeInTheDocument()
})

test('renders the fetched trips expanded and the archive door with the remaining count', async () => {
  vi.mocked(getPurchases).mockResolvedValue(
    page([trip('a'), trip('b'), trip('c')], 5),
  )
  renderStack()
  await waitFor(() => expect(screen.getByText(/Store a/)).toBeInTheDocument())
  expect(screen.getByText('Compras anteriores')).toBeInTheDocument()
  expect(screen.getByText('2')).toBeInTheDocument()
  await waitFor(() => {
    for (const id of ['a', 'b', 'c']) {
      expect(getPurchaseItems).toHaveBeenCalledWith(getToken, 'l1', id)
    }
  })
})

test('only the first ten stand in the open; the eleventh waits behind the door', async () => {
  const trips = Array.from({ length: 12 }, (_, i) =>
    trip(`t${String(i).padStart(2, '0')}`),
  )
  vi.mocked(getPurchases).mockResolvedValue(page(trips, 12))
  renderStack()
  await waitFor(() => expect(screen.getByText(/Store t00/)).toBeInTheDocument())
  expect(screen.getByText(/Store t09/)).toBeInTheDocument()
  expect(screen.queryByText(/Store t10/)).not.toBeInTheDocument()
  expect(screen.getByText('Compras anteriores')).toBeInTheDocument()
  expect(screen.getByText('2')).toBeInTheDocument()
})

test('the first page arrives with lines, so expanded cards skip the per-card fetch', async () => {
  vi.mocked(getPurchases).mockResolvedValue(
    page([trip('a', { items: [line('la', 'Leche entera')] })], 1),
  )
  renderStack()
  await waitFor(() =>
    expect(screen.getByText('Leche entera')).toBeInTheDocument(),
  )
  expect(getPurchases).toHaveBeenCalledWith(getToken, 'l1', {
    offset: 0,
    limit: 12,
    includeItems: true,
  })
  await act(async () => {})
  expect(getPurchaseItems).not.toHaveBeenCalled()
})

test('a manual purchase dated today (future closed_at) still shows', async () => {
  vi.mocked(getPurchases).mockResolvedValue(
    page(
      [
        trip('manual', {
          closed_at: '2099-01-01T00:00:00',
          tears_off_at: '2099-01-01T00:00:00',
          line_count: 0,
        }),
      ],
      1,
    ),
  )
  renderStack()
  await waitFor(() =>
    expect(screen.getByText(/Store manual/)).toBeInTheDocument(),
  )
})

test('the archive door unfolds the rest in place and the sentinel pages more in', async () => {
  vi.mocked(getPurchases).mockImplementation((_t, _l, opts) => {
    const offset = opts?.offset ?? 0
    return Promise.resolve(
      offset === 0
        ? page([trip('a'), trip('b'), trip('c')], 5)
        : page([trip('d'), trip('e')], 5),
    )
  })
  renderStack()
  await waitFor(() => expect(screen.getByText(/Store a/)).toBeInTheDocument())

  act(() => {
    screen.getByText('Compras anteriores').click()
  })

  await waitFor(() => expect(ioCallback).toBeTruthy())
  await act(async () => {
    ioCallback?.(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    )
  })
  await waitFor(() => expect(screen.getByText(/Store e/)).toBeInTheDocument())
  expect(screen.getByText(/Store d/)).toBeInTheDocument()
})

test('search mode renders all matching trips and hides both doors', async () => {
  vi.mocked(getPurchases).mockResolvedValue(page([trip('a')], 1))
  vi.mocked(searchPurchases).mockResolvedValue({
    results: [
      searchTrip('a', [line('la', 'Leche entera')], {
        store: 'Mercadona',
        line_count: 9,
      }),
      searchTrip('b', [line('lb', 'Leche sin lactosa')], {
        store: 'Lidl',
        line_count: 3,
      }),
    ],
  })
  render(<Stack listId="l1" getToken={getToken} searching query="leche" />)

  await waitFor(() =>
    expect(screen.getByText('Leche entera')).toBeInTheDocument(),
  )
  expect(screen.getByText('Leche sin lactosa')).toBeInTheDocument()
  expect(screen.getByText('1 de 9')).toBeInTheDocument()
  expect(screen.getByText('1 de 3')).toBeInTheDocument()
  expect(screen.queryByText('Guardar un ticket')).not.toBeInTheDocument()
  expect(screen.queryByText('Compras anteriores')).not.toBeInTheDocument()
  expect(searchPurchases).toHaveBeenCalledWith(getToken, 'l1', 'leche')
})

test('passes onCorrect to stacked cards but not to search results', async () => {
  const onCorrect = vi.fn()
  const a = trip('a')
  vi.mocked(getPurchases).mockResolvedValue(page([a], 1))
  const { rerender } = render(
    <Stack listId="l1" getToken={getToken} onCorrect={onCorrect} />,
  )
  const pencil = await screen.findByRole('button', {
    name: 'Corregir la compra',
  })
  act(() => pencil.click())
  expect(onCorrect).toHaveBeenCalledWith(a)

  vi.mocked(searchPurchases).mockResolvedValue({
    results: [searchTrip('a', [line('la', 'Leche entera')])],
  })
  rerender(
    <Stack
      listId="l1"
      getToken={getToken}
      onCorrect={onCorrect}
      searching
      query="leche"
    />,
  )
  await waitFor(() =>
    expect(screen.getByText('Leche entera')).toBeInTheDocument(),
  )
  expect(
    screen.queryByRole('button', { name: 'Corregir la compra' }),
  ).not.toBeInTheDocument()
})

test('the non-search stack is unaffected by an inactive search prop', async () => {
  vi.mocked(getPurchases).mockResolvedValue(page([trip('a')], 1))
  render(<Stack listId="l1" getToken={getToken} searching query="   " />)
  await waitFor(() => expect(screen.getByText(/Store a/)).toBeInTheDocument())
  expect(screen.getByText('Guardar un ticket')).toBeInTheDocument()
  expect(searchPurchases).not.toHaveBeenCalled()
})

test('reports the search read to the caller: open while in flight, then the count', async () => {
  vi.mocked(getPurchases).mockResolvedValue(page([trip('a')], 1))
  vi.mocked(searchPurchases).mockResolvedValue({
    results: [searchTrip('a', [line('la', 'Leche entera')])],
  })
  const onSearchResults = vi.fn()
  const { rerender } = render(
    <Stack
      listId="l1"
      getToken={getToken}
      searching
      query="leche"
      onSearchResults={onSearchResults}
    />,
  )
  expect(onSearchResults).toHaveBeenCalledWith(null)
  await waitFor(() => expect(onSearchResults).toHaveBeenCalledWith(1))

  onSearchResults.mockClear()
  rerender(
    <Stack
      listId="l1"
      getToken={getToken}
      query=""
      onSearchResults={onSearchResults}
    />,
  )
  await waitFor(() => expect(onSearchResults).toHaveBeenCalledWith(null))
  expect(onSearchResults).not.toHaveBeenCalledWith(expect.any(Number))
})

test('a failed search read reports zero, not a stuck in-flight', async () => {
  vi.mocked(getPurchases).mockResolvedValue(page([trip('a')], 1))
  vi.mocked(searchPurchases).mockRejectedValue(new Error('boom'))
  const onSearchResults = vi.fn()
  render(
    <Stack
      listId="l1"
      getToken={getToken}
      searching
      query="leche"
      onSearchResults={onSearchResults}
    />,
  )
  await waitFor(() => expect(onSearchResults).toHaveBeenCalledWith(0))
})

test('refetch re-runs the active search and updates results', async () => {
  vi.mocked(getPurchases).mockResolvedValue(page([trip('a')], 1))
  vi.mocked(searchPurchases)
    .mockResolvedValueOnce({
      results: [
        searchTrip('a', [
          line('la', 'Leche entera'),
          line('lb', 'Leche desnatada'),
        ]),
      ],
    })
    .mockResolvedValueOnce({
      results: [searchTrip('a', [line('lb', 'Leche desnatada')])],
    })
  const stackRef = createRef<StackHandle>()
  const onSearchResults = vi.fn()
  render(
    <Stack
      ref={stackRef}
      listId="l1"
      getToken={getToken}
      searching
      query="leche"
      onSearchResults={onSearchResults}
    />,
  )

  await waitFor(() =>
    expect(screen.getByText('Leche entera')).toBeInTheDocument(),
  )
  await act(async () => {
    await stackRef.current?.refetch()
  })

  expect(screen.queryByText('Leche entera')).not.toBeInTheDocument()
  expect(screen.getByText('Leche desnatada')).toBeInTheDocument()
  expect(searchPurchases).toHaveBeenCalledTimes(2)
})
