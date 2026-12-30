import { act, render, screen, waitFor } from '@testing-library/react'
import { type ComponentProps, useEffect } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { type TripStack, useStack } from '../hooks/useStack'
import { getPurchaseItems, getPurchases, searchPurchases } from '../lib/api'
import type {
  ListItem,
  PurchasePage,
  PurchaseSearchTrip,
  PurchaseSummary,
} from '../types'
import { Stack } from './Stack'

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
  receipt: null,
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

let stack: TripStack

function StackHarness({
  query,
  onSearchHits,
  ...props
}: Omit<ComponentProps<typeof Stack>, 'stack'> & {
  query?: string
  onSearchHits?: (hits: number | null) => void
}) {
  const current = useStack('l1', getToken, query)
  const { searchHits } = current
  useEffect(() => {
    stack = current
  })
  useEffect(() => {
    onSearchHits?.(searchHits)
  }, [searchHits, onSearchHits])
  return <Stack stack={current} {...props} />
}

function renderStack() {
  return render(<StackHarness />)
}

const manyTrips = (from: number, to: number, over = {}) =>
  Array.from({ length: to - from + 1 }, (_, i) => trip(`n${from + i}.`, over))

function serve(server: { trips: PurchaseSummary[] }) {
  vi.mocked(getPurchases).mockImplementation((_t, _l, opts) => {
    const { offset = 0, limit = 20, includeItems = false } = opts ?? {}
    return Promise.resolve(
      page(
        server.trips
          .slice(offset, offset + limit)
          .map((t) => ({ ...t, items: includeItems ? (t.items ?? []) : null })),
        server.trips.length,
      ),
    )
  })
}

async function reachSentinel() {
  await act(async () => {
    ioCallback?.(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    )
  })
}

async function openArchive() {
  const door = await screen.findByText('Compras anteriores')
  act(() => door.click())
}

const shownStores = () =>
  screen
    .getAllByText(/Store n\d+\./)
    .map((el) => /n\d+/.exec(el.textContent)?.[0])

const names = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `n${from + i}`)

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
        : page([trip('c'), trip('d'), trip('e')], 5),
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
  render(<StackHarness query="leche" />)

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
  const { rerender } = render(<StackHarness onCorrect={onCorrect} />)
  const pencil = await screen.findByRole('button', {
    name: 'Corregir la compra',
  })
  act(() => pencil.click())
  expect(onCorrect).toHaveBeenCalledWith(a)

  vi.mocked(searchPurchases).mockResolvedValue({
    results: [searchTrip('a', [line('la', 'Leche entera')])],
  })
  rerender(<StackHarness onCorrect={onCorrect} query="leche" />)
  await waitFor(() =>
    expect(screen.getByText('Leche entera')).toBeInTheDocument(),
  )
  expect(
    screen.queryByRole('button', { name: 'Corregir la compra' }),
  ).not.toBeInTheDocument()
})

test('the non-search stack is unaffected by an inactive search prop', async () => {
  vi.mocked(getPurchases).mockResolvedValue(page([trip('a')], 1))
  render(<StackHarness query="   " />)
  await waitFor(() => expect(screen.getByText(/Store a/)).toBeInTheDocument())
  expect(screen.getByText('Guardar un ticket')).toBeInTheDocument()
  expect(searchPurchases).not.toHaveBeenCalled()
})

test('reports the search read to the caller: open while in flight, then the count', async () => {
  vi.mocked(getPurchases).mockResolvedValue(page([trip('a')], 1))
  vi.mocked(searchPurchases).mockResolvedValue({
    results: [searchTrip('a', [line('la', 'Leche entera')])],
  })
  const onSearchHits = vi.fn()
  const { rerender } = render(
    <StackHarness query="leche" onSearchHits={onSearchHits} />,
  )
  expect(onSearchHits).toHaveBeenCalledWith(null)
  await waitFor(() => expect(onSearchHits).toHaveBeenCalledWith(1))

  onSearchHits.mockClear()
  rerender(<StackHarness query="" onSearchHits={onSearchHits} />)
  await waitFor(() => expect(onSearchHits).toHaveBeenCalledWith(null))
  expect(onSearchHits).not.toHaveBeenCalledWith(expect.any(Number))
})

test('a failed search read reports zero, not a stuck in-flight', async () => {
  vi.mocked(getPurchases).mockResolvedValue(page([trip('a')], 1))
  vi.mocked(searchPurchases).mockRejectedValue(new Error('boom'))
  const onSearchHits = vi.fn()
  render(<StackHarness query="leche" onSearchHits={onSearchHits} />)
  await waitFor(() => expect(onSearchHits).toHaveBeenCalledWith(0))
})

test('a refresh re-runs the active search and updates results', async () => {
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
  const onSearchHits = vi.fn()
  render(<StackHarness query="leche" onSearchHits={onSearchHits} />)

  await waitFor(() =>
    expect(screen.getByText('Leche entera')).toBeInTheDocument(),
  )
  await act(async () => {
    await stack.refresh()
  })

  expect(screen.queryByText('Leche entera')).not.toBeInTheDocument()
  expect(screen.getByText('Leche desnatada')).toBeInTheDocument()
  expect(searchPurchases).toHaveBeenCalledTimes(2)
})

test('a refresh with the archive open keeps every loaded trip and the expanded ones', async () => {
  const server = {
    trips: manyTrips(1, 38).map((t) => ({
      ...t,
      items: [line(`l-${t.id}`, `Line ${t.id}`)],
    })),
  }
  serve(server)
  vi.mocked(getPurchaseItems).mockImplementation((_t, _l, id) =>
    Promise.resolve([line(`l-${id}`, `Line ${id}`)]),
  )
  renderStack()
  await openArchive()
  await reachSentinel()
  await reachSentinel()
  expect(shownStores()).toEqual(names(1, 38))

  const card = screen.getByRole('button', { name: /Store n26\./ })
  act(() => card.click())
  expect(await screen.findByText('Line n26.')).toBeInTheDocument()

  await act(() => stack.refresh())

  expect(shownStores()).toEqual(names(1, 38))
  expect(screen.getByRole('button', { name: /Store n26\./ })).toBe(card)
  expect(card).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Line n26.')).toBeInTheDocument()
})

test('a new trip pushes the tenth down without remounting it or dropping the last', async () => {
  const server = { trips: manyTrips(1, 32) }
  serve(server)
  renderStack()
  await openArchive()
  await reachSentinel()
  const tenth = screen.getByRole('button', { name: /Store n10\./ })

  server.trips = [trip('n0.'), ...server.trips]
  await act(() => stack.refresh())

  expect(shownStores()).toEqual(names(0, 32))
  expect(screen.getByRole('button', { name: /Store n10\./ })).toBe(tenth)
  expect(tenth).toHaveAttribute('aria-expanded', 'true')
})

test('a refresh reads a long window in chunks the server accepts', async () => {
  serve({ trips: manyTrips(1, 130) })
  renderStack()
  await openArchive()
  for (let i = 0; i < 6; i++) await reachSentinel()
  expect(shownStores()).toHaveLength(130)
  vi.mocked(getPurchases).mockClear()

  await act(() => stack.refresh())

  expect(shownStores()).toEqual(names(1, 130))
  expect(
    vi.mocked(getPurchases).mock.calls.map(([, , o]) => [o?.offset, o?.limit]),
  ).toEqual([
    [0, 100],
    [100, 30],
  ])
})

test('a page that lands after a refresh is dropped and asked for again', async () => {
  const server = { trips: manyTrips(1, 38) }
  serve(server)
  renderStack()
  await openArchive()

  let landPage: (p: PurchasePage) => void = () => {}
  vi.mocked(getPurchases).mockImplementationOnce(
    () => new Promise((resolve) => (landPage = resolve)),
  )
  await reachSentinel()
  const stale = page(server.trips.slice(12, 32), 38)
  server.trips = server.trips.filter((t) => t.id !== 'n5.')
  await act(() => stack.refresh())
  await act(async () => landPage(stale))
  await reachSentinel()
  await reachSentinel()

  expect(shownStores()).toEqual([...names(1, 4), ...names(6, 38)])
})

test('a page that lands during a refresh stays on screen', async () => {
  const server = { trips: manyTrips(1, 38) }
  serve(server)
  renderStack()
  await openArchive()

  let landRefresh: (p: PurchasePage) => void = () => {}
  vi.mocked(getPurchases).mockImplementationOnce(
    () => new Promise((resolve) => (landRefresh = resolve)),
  )
  let refreshed: Promise<void> = Promise.resolve()
  act(() => {
    refreshed = stack.refresh()
  })
  await reachSentinel()
  expect(shownStores()).toEqual(names(1, 32))
  await act(async () => {
    landRefresh(page(server.trips.slice(0, 12), 38))
    await refreshed
  })

  expect(shownStores()).toEqual(names(1, 32))
})

test('a trip added between two pages shows no trip twice', async () => {
  const server = { trips: manyTrips(1, 38) }
  serve(server)
  renderStack()
  await openArchive()
  server.trips = [trip('n0.'), ...server.trips]
  await reachSentinel()
  await reachSentinel()
  expect(shownStores()).toEqual(names(1, 38))

  await act(() => stack.refresh())
  expect(shownStores()).toEqual(names(0, 38))
})

test('a trip deleted between two pages leaves no gap', async () => {
  const server = { trips: manyTrips(1, 38) }
  serve(server)
  renderStack()
  await openArchive()
  server.trips = server.trips.filter((t) => t.id !== 'n5.')
  await reachSentinel()
  await reachSentinel()
  await reachSentinel()
  expect(shownStores()).toEqual([...names(1, 4), ...names(6, 38)])
})

test('an older refresh that lands last does not undo a newer one', async () => {
  const server = { trips: [trip('n1.')] }
  serve(server)
  renderStack()
  await screen.findByText(/Store n1\./)

  let landOld: (p: PurchasePage) => void = () => {}
  vi.mocked(getPurchases).mockImplementationOnce(
    () => new Promise((resolve) => (landOld = resolve)),
  )
  let old: Promise<void> = Promise.resolve()
  act(() => {
    old = stack.refresh()
  })
  server.trips = [trip('n0.'), trip('n1.')]
  await act(() => stack.refresh())
  await act(async () => {
    landOld(page([trip('n1.')], 1))
    await old
  })

  expect(shownStores()).toEqual(['n0', 'n1'])
})
