import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { getReceiptFileUrl, searchPurchases } from '../lib/api'
import { loadReceiptThumb } from '../lib/receiptThumb'
import type {
  ListItem,
  PurchaseHeader,
  PurchaseSearchResults,
  PurchaseSummary,
} from '../types'
import { useStack } from './useStack'

vi.mock('../lib/api')
vi.mock('../lib/receiptThumb')

const getToken = () => Promise.resolve('t')

const trip = (
  id: string,
  over: Partial<PurchaseHeader> = {},
): PurchaseHeader => ({
  id,
  list_id: 'l1',
  opened_at: '2026-07-20T09:00:00Z',
  tears_off_at: '2026-07-21T00:00:00Z',
  closed_at: '2026-07-20T20:00:00Z',
  store: null,
  total: 10,
  has_receipt: false,
  receipt: null,
  ...over,
})

const line = (id: string, over: Partial<ListItem> = {}) =>
  ({
    id,
    name: id,
    purchase_id: 'a',
    purchased: true,
    purchased_at: '2026-07-20T10:00:00Z',
    created_at: '2026-07-20T09:00:00Z',
    ...over,
  }) as ListItem

const hits = (...ids: string[]): PurchaseSearchResults => ({
  results: [
    {
      trip: { ...trip('a'), line_count: 9 } as PurchaseSummary,
      lines: ids.map((id) => line(id)),
    },
  ],
})

interface Painted {
  listId?: string
  query?: string
  cursor?: string | null
  purchases?: PurchaseHeader[]
  items?: ListItem[]
}

function renderStack(initial: Painted) {
  let renders = 0
  const { result, rerender } = renderHook(
    ({
      listId = 'l1',
      query = '',
      cursor = 'c1',
      purchases = [],
      items = [],
    }: Painted) => {
      renders += 1
      return useStack(listId, getToken, query, { cursor, purchases, items })
    },
    { initialProps: initial },
  )
  return { result, rerender, renders: () => renders }
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const found = (results: { lines: ListItem[] }[]) =>
  results.map(({ lines }) => lines.map(({ name }) => name))

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-07-20T21:59:50Z') })
  vi.mocked(searchPurchases).mockReset()
})

afterEach(() => void vi.useRealTimers())

describe('the trips', () => {
  const cart = trip('cart', {
    closed_at: null,
    tears_off_at: '2026-07-20T22:00:00Z',
  })
  const inCart = line('pan', { purchase_id: 'cart' })
  const ids = (trips: PurchaseSummary[]) => trips.map(({ id }) => id)

  test('the open cart joins the stack at midnight, with no change to tell it', async () => {
    const purchases = [trip('a'), cart]
    const items = [inCart]
    const { result } = renderStack({ purchases, items })
    expect(ids(result.current.trips)).toEqual(['a'])
    await wait(9000)
    expect(ids(result.current.trips)).toEqual(['a'])
    await wait(1000)
    expect(ids(result.current.trips)).toEqual(['cart', 'a'])
    expect(result.current.trips[0].items).toEqual([inCart])
  })

  test('each unclosed trip joins at its own midnight', async () => {
    const later = { ...cart, id: 'later', tears_off_at: '2026-07-20T22:00:30Z' }
    const purchases = [later, cart]
    const items = [inCart, line('ajo', { purchase_id: 'later' })]
    const { result } = renderStack({ purchases, items })
    await wait(10_000)
    expect(ids(result.current.trips)).toEqual(['cart'])
    await wait(30_000)
    expect(ids(result.current.trips)).toEqual(['later', 'cart'])
  })

  test('a cart that a sync brings joins at midnight too', async () => {
    const { result, rerender, renders } = renderStack({})
    const purchases = [cart]
    const items = [inCart]
    rerender({ purchases, items })
    const rendersBefore = renders()
    await wait(9000)
    expect(renders()).toBe(rendersBefore)
    await wait(1000)
    expect(ids(result.current.trips)).toEqual(['cart'])
  })

  test('the clock runs only while a trip is open', () => {
    const purchases = [cart]
    const items = [inCart]
    const { rerender } = renderStack({ purchases, items })
    expect(vi.getTimerCount()).toBe(1)
    rerender({ purchases: [trip('a')], items })
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('the search', () => {
  const items = [line('leche'), line('pan')]

  test('waits for the typing to stop and drops the answer to an older query', async () => {
    let landOld!: (answer: PurchaseSearchResults) => void
    vi.mocked(searchPurchases).mockReturnValueOnce(
      new Promise((resolve) => (landOld = resolve)),
    )
    const { result, rerender } = renderStack({ query: ' pa ', items })
    await wait(299)
    expect(searchPurchases).not.toHaveBeenCalled()
    await wait(1)
    expect(searchPurchases).toHaveBeenCalledWith(getToken, 'l1', 'pa')

    vi.mocked(searchPurchases).mockReturnValueOnce(new Promise(() => {}))
    rerender({ query: 'leche', items })
    await wait(300)
    await act(async () => landOld(hits('pan')))
    expect(result.current.searchHits).toBeNull()
    expect(result.current.searchResults).toEqual([])
  })

  test('runs again when a sync brings changes, and keeps its results meanwhile', async () => {
    vi.mocked(searchPurchases).mockResolvedValueOnce(hits('leche'))
    const { result, rerender } = renderStack({ query: 'e', items })
    await wait(300)
    expect(result.current.searchHits).toBe(1)

    let land!: (answer: PurchaseSearchResults) => void
    vi.mocked(searchPurchases).mockReturnValueOnce(
      new Promise((resolve) => (land = resolve)),
    )
    rerender({ query: 'e', items: [...items], cursor: 'c1' })
    await wait(300)
    expect(searchPurchases).toHaveBeenCalledTimes(1)
    rerender({ query: 'e', items, cursor: 'c2' })
    await wait(300)
    expect(searchPurchases).toHaveBeenCalledTimes(2)
    expect(found(result.current.searchResults)).toEqual([['leche']])
    await act(async () => land(hits('leche', 'pan')))
    expect(found(result.current.searchResults)).toEqual([['leche', 'pan']])
  })

  test('shows the lines as they are on screen, without a deleted one', async () => {
    vi.mocked(searchPurchases).mockResolvedValue(hits('leche', 'pan'))
    const { result, rerender } = renderStack({ query: 'e', items })
    await wait(300)
    rerender({ query: 'e', items: [line('pan', { name: 'Pan integral' })] })
    expect(found(result.current.searchResults)).toEqual([['Pan integral']])
    expect(result.current.searchHits).toBe(1)
    rerender({ query: 'e', items: [] })
    expect(result.current.searchHits).toBe(0)
  })

  test('a failed first search counts zero and tries again', async () => {
    vi.mocked(searchPurchases)
      .mockRejectedValueOnce(new Error('Network'))
      .mockResolvedValueOnce(hits('leche'))
    const { result } = renderStack({ query: 'leche', items })
    await wait(300)
    expect(result.current.searchHits).toBe(0)
    await wait(5000)
    expect(result.current.searchHits).toBe(1)
    await wait(60_000)
    expect(searchPurchases).toHaveBeenCalledTimes(2)
  })

  test('a failed repeat keeps the results, and leaving stops the retries', async () => {
    vi.mocked(searchPurchases)
      .mockResolvedValueOnce(hits('leche'))
      .mockRejectedValue(new Error('Network'))
    const { result, rerender } = renderStack({ query: 'leche', items })
    await wait(300)
    rerender({ query: 'leche', items, cursor: 'c2' })
    await wait(300)
    expect(searchPurchases).toHaveBeenCalledTimes(2)
    expect(result.current.searchHits).toBe(1)

    rerender({ query: '', items, cursor: 'c2' })
    await wait(60_000)
    expect(searchPurchases).toHaveBeenCalledTimes(2)
    expect(result.current.searchHits).toBeNull()
    expect(result.current.searchResults).toEqual([])
  })

  test('a new search never starts with the results of one already left', async () => {
    vi.mocked(searchPurchases)
      .mockResolvedValueOnce(hits('leche'))
      .mockReturnValue(new Promise(() => {}))
    const { result, rerender } = renderStack({ query: 'leche', items })
    await wait(300)
    expect(found(result.current.searchResults)).toEqual([['leche']])
    rerender({ query: '', items })
    expect(result.current.searchResults).toEqual([])
    rerender({ query: 'pan', items })
    expect(result.current.searchResults).toEqual([])
  })

  test('a search that fails after the query changed says nothing', async () => {
    let fail!: (err: Error) => void
    vi.mocked(searchPurchases)
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
      .mockReturnValue(new Promise(() => {}))
    const { result, rerender } = renderStack({ query: 'pan', items })
    await wait(300)
    rerender({ query: 'leche', items })
    await act(async () => fail(new Error('Network')))
    expect(result.current.searchHits).toBeNull()
    await wait(60_000)
    expect(searchPurchases).toHaveBeenCalledTimes(2)
  })

  test('the hits of one list never count in another', async () => {
    vi.mocked(searchPurchases)
      .mockResolvedValueOnce(hits('leche'))
      .mockReturnValue(new Promise(() => {}))
    const { result, rerender } = renderStack({ query: 'leche', items })
    await wait(300)
    rerender({ listId: 'l2', query: 'leche', items })
    expect(result.current.searchHits).toBeNull()
    await wait(300)
    expect(searchPurchases).toHaveBeenLastCalledWith(getToken, 'l2', 'leche')
  })
})

test('receipt files are asked for by list and scan', () => {
  const { result, rerender } = renderStack({})
  rerender({ listId: 'l2' })
  void result.current.loadReceiptFileUrl('s1')
  void result.current.loadReceiptThumb('s2')
  expect(getReceiptFileUrl).toHaveBeenCalledWith(getToken, 'l2', 's1')
  expect(loadReceiptThumb).toHaveBeenCalledWith(getToken, 'l2', 's2')
})
