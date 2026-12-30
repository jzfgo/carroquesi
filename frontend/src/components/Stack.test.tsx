import { act, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { TripStack } from '../hooks/useStack'
import type { ListItem, PurchaseSearchTrip, PurchaseSummary } from '../types'
import { Stack } from './Stack'

let ioCallback: IntersectionObserverCallback | null = null
let observed: Element | null = null
class MockIO {
  constructor(cb: IntersectionObserverCallback) {
    ioCallback = cb
  }
  observe(el: Element) {
    observed = el
  }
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
  items: [],
  ...over,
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

type Props = Omit<ComponentProps<typeof Stack>, 'stack'> & Partial<TripStack>

function StackOf({
  trips = [],
  searchQuery = '',
  searchResults = [],
  ...props
}: Props) {
  return (
    <Stack
      stack={{
        trips,
        searchQuery,
        searchResults,
        searchHits: null,
        loadReceiptFileUrl: vi.fn(),
        loadReceiptThumbUrl: vi.fn(),
      }}
      {...props}
    />
  )
}

const manyTrips = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) =>
    trip(`n${from + i}.`, {
      items: [line(`l${from + i}`, `Line ${from + i}.`)],
    }),
  )

const reachSentinel = () =>
  act(() =>
    ioCallback?.(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    ),
  )

const openArchive = () =>
  act(() => screen.getByText('Compras anteriores').click())

const card = (n: number) =>
  screen.getByRole('button', { name: new RegExp(`Store n${n}\\.`) })

const shownStores = () =>
  screen
    .getAllByText(/Store n\d+\./)
    .map((el) => /n\d+/.exec(el.textContent)?.[0])

const names = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `n${from + i}`)

test('empty stack shows only the always-present save-ticket door', () => {
  render(<StackOf />)
  expect(screen.getByText('Guardar un ticket')).toBeInTheDocument()
  expect(screen.queryByText('Compras anteriores')).not.toBeInTheDocument()
})

test('ten trips stand open and the rest wait behind the door, with their count', () => {
  render(<StackOf trips={manyTrips(1, 12)} />)
  expect(shownStores()).toEqual(names(1, 10))
  expect(screen.getByText('Line 10.')).toBeInTheDocument()
  expect(screen.getByText('Compras anteriores')).toBeInTheDocument()
  expect(screen.getByText('2')).toBeInTheDocument()
  expect(ioCallback).toBeNull()
})

test('ten trips need no door', () => {
  render(<StackOf trips={manyTrips(1, 10)} />)
  expect(screen.queryByText('Compras anteriores')).not.toBeInTheDocument()
})

test('the archive paints in steps as the scroll reaches its end', () => {
  render(<StackOf trips={manyTrips(1, 65)} />)
  openArchive()
  expect(shownStores()).toEqual(names(1, 30))
  expect(card(11)).toHaveAttribute('aria-expanded', 'false')
  act(() =>
    ioCallback?.(
      [{ isIntersecting: false } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    ),
  )
  expect(shownStores()).toHaveLength(30)
  reachSentinel()
  expect(shownStores()).toEqual(names(1, 50))
  reachSentinel()
  expect(shownStores()).toEqual(names(1, 65))
  expect(document.querySelector('.stack__sentinel')).toBeNull()
})

test('a trip closed by another member folds and unmounts nothing', () => {
  const { rerender } = render(<StackOf trips={manyTrips(1, 60)} />)
  openArchive()
  const tenth = card(10)
  const opened = card(26)
  const last = card(30)
  act(() => opened.click())
  expect(screen.getByText('Line 26.')).toBeInTheDocument()

  rerender(<StackOf trips={manyTrips(0, 60)} />)

  expect(shownStores()).toEqual(names(0, 30))
  expect(card(10)).toBe(tenth)
  expect(tenth).toHaveAttribute('aria-expanded', 'true')
  expect(card(26)).toBe(opened)
  expect(opened).toHaveAttribute('aria-expanded', 'true')
  expect(card(30)).toBe(last)
})

test('a deleted trip leaves no gap and takes no other with it', () => {
  const { rerender } = render(<StackOf trips={manyTrips(1, 60)} />)
  openArchive()
  const last = card(30)
  rerender(<StackOf trips={manyTrips(1, 60).filter((t) => t.id !== 'n5.')} />)
  expect(shownStores()).toEqual([...names(1, 4), ...names(6, 31)])
  expect(card(30)).toBe(last)
})

test('scrolling goes on painting after a search', () => {
  const trips = manyTrips(1, 65)
  const { rerender } = render(<StackOf trips={trips} />)
  openArchive()
  rerender(<StackOf trips={trips} searchQuery="pan" />)
  rerender(<StackOf trips={trips} />)
  expect(observed).toBe(document.querySelector('.stack__sentinel'))
  reachSentinel()
  expect(shownStores()).toEqual(names(1, 50))
})

test('search mode renders all matching trips and hides both doors', () => {
  render(
    <StackOf
      trips={manyTrips(1, 12)}
      searchQuery="leche"
      searchResults={[
        searchTrip('a', [line('la', 'Leche entera')], { line_count: 9 }),
        searchTrip('b', [line('lb', 'Leche sin lactosa')]),
      ]}
    />,
  )
  expect(screen.getByText('Leche entera')).toBeInTheDocument()
  expect(screen.getByText('Leche sin lactosa')).toBeInTheDocument()
  expect(screen.getByText('1 de 9')).toBeInTheDocument()
  expect(screen.getByText('1 de 3')).toBeInTheDocument()
  expect(screen.queryByText('Guardar un ticket')).not.toBeInTheDocument()
  expect(screen.queryByText('Compras anteriores')).not.toBeInTheDocument()
})

test('passes onCorrect to stacked cards but not to search results', () => {
  const onCorrect = vi.fn()
  const a = trip('a', { items: [line('la', 'Leche entera')] })
  const { rerender } = render(<StackOf trips={[a]} onCorrect={onCorrect} />)
  act(() => screen.getByRole('button', { name: 'Corregir la compra' }).click())
  expect(onCorrect).toHaveBeenCalledWith(a)

  rerender(
    <StackOf
      trips={[a]}
      onCorrect={onCorrect}
      searchQuery="leche"
      searchResults={[searchTrip('a', [line('la', 'Leche entera')])]}
    />,
  )
  expect(screen.getByText('Leche entera')).toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Corregir la compra' }),
  ).not.toBeInTheDocument()
})
