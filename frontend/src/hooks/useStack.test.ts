import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { getPurchases, searchPurchases } from '../lib/api'
import type {
  PurchasePage,
  PurchaseSearchResults,
  PurchaseSummary,
} from '../types'
import { useStack } from './useStack'

vi.mock('../lib/api')

const getToken = () => Promise.resolve('t')

const trip = (id: string): PurchaseSummary => ({
  id,
  list_id: 'l1',
  opened_at: '2026-07-20T09:00:00',
  tears_off_at: '2026-07-21T00:00:00',
  closed_at: '2026-07-20T20:00:00',
  store: null,
  total: 10,
  line_count: 0,
  has_receipt: false,
  receipt: null,
  items_total: null,
  items: [],
})

const page = (...ids: string[]): PurchasePage => ({
  purchases: ids.map(trip),
  total: ids.length,
})

const hits = (...ids: string[]): PurchaseSearchResults => ({
  results: ids.map((id) => ({ trip: trip(id), lines: [] })),
})

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  let reject: (reason: unknown) => void = () => {}
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function renderStackHook(initial: { listId: string; query?: string }) {
  return renderHook(
    ({ listId, query }: { listId: string; query?: string }) =>
      useStack(listId, getToken, query),
    { initialProps: initial },
  )
}

beforeEach(() => {
  vi.mocked(getPurchases).mockResolvedValue(page('a'))
})

test('opening another list hides the trips of the last one until its own land', async () => {
  const { result, rerender } = renderStackHook({ listId: 'l1' })
  await waitFor(() => expect(result.current.loading).toBe(false))

  const next = deferred<PurchasePage>()
  vi.mocked(getPurchases).mockReturnValueOnce(next.promise)
  rerender({ listId: 'l2' })
  expect(result.current.loading).toBe(true)
  expect(result.current.trips).toEqual([])

  await act(async () => next.resolve(page('b')))
  expect(result.current.trips.map((t) => t.id)).toEqual(['b'])
})

test('a read of the last list that lands late never shows in the next one', async () => {
  const { result, rerender } = renderStackHook({ listId: 'l1' })
  await waitFor(() => expect(result.current.loading).toBe(false))

  const late = deferred<PurchasePage>()
  vi.mocked(getPurchases).mockReturnValueOnce(late.promise)
  act(() => void result.current.refresh())
  vi.mocked(getPurchases).mockReturnValueOnce(new Promise(() => {}))
  rerender({ listId: 'l2' })
  await act(async () => late.resolve(page('a')))

  expect(result.current.loading).toBe(true)
  expect(result.current.trips).toEqual([])
})

test('a failed first read shows an empty stack, and a refresh fills it', async () => {
  vi.mocked(getPurchases).mockRejectedValueOnce(new Error('Network'))
  const { result } = renderStackHook({ listId: 'l1' })
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(result.current.trips).toEqual([])
  expect(result.current.needsRefresh()).toBe(true)

  await act(() => result.current.refresh())
  expect(result.current.trips.map((t) => t.id)).toEqual(['a'])
  expect(result.current.needsRefresh()).toBe(false)
})

test('a failed refresh rejects and keeps the trips on screen', async () => {
  const { result } = renderStackHook({ listId: 'l1' })
  await waitFor(() => expect(result.current.loading).toBe(false))
  vi.mocked(getPurchases).mockRejectedValueOnce(new Error('Network'))
  await act(() => expect(result.current.refresh()).rejects.toThrow('Network'))
  expect(result.current.trips.map((t) => t.id)).toEqual(['a'])
})

test('an answer to the last search never counts for the next one', async () => {
  const late = deferred<PurchaseSearchResults>()
  vi.mocked(searchPurchases).mockReturnValueOnce(late.promise)
  const { result, rerender } = renderStackHook({ listId: 'l1', query: 'pan' })
  await waitFor(() => expect(searchPurchases).toHaveBeenCalledTimes(1))

  vi.mocked(searchPurchases).mockReturnValueOnce(new Promise(() => {}))
  rerender({ listId: 'l1', query: 'leche' })
  await act(async () => late.resolve(hits('a')))
  expect(result.current.searchHits).toBeNull()
  expect(result.current.searchResults).toEqual([])
})

test('a refresh keeps the search results until the new ones land', async () => {
  vi.mocked(searchPurchases).mockResolvedValueOnce(hits('a', 'b'))
  const { result } = renderStackHook({ listId: 'l1', query: 'pan' })
  await waitFor(() => expect(result.current.searchHits).toBe(2))

  const next = deferred<PurchaseSearchResults>()
  vi.mocked(searchPurchases).mockReturnValueOnce(next.promise)
  let refreshed: Promise<void> = Promise.resolve()
  await act(async () => {
    refreshed = result.current.refresh()
  })
  expect(result.current.searchHits).toBe(2)
  await act(async () => {
    next.resolve(hits('b'))
    await refreshed
  })
  expect(result.current.searchHits).toBe(1)
})

const ids = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `t${from + i}`)

test('loading more stops when the trips left were deleted', async () => {
  vi.mocked(getPurchases).mockResolvedValueOnce({
    ...page(...ids(1, 12)),
    total: 13,
  })
  const { result } = renderStackHook({ listId: 'l1' })
  await waitFor(() => expect(result.current.hasMore).toBe(true))

  vi.mocked(getPurchases).mockResolvedValueOnce({ ...page('t12'), total: 12 })
  await act(async () => result.current.loadMore())

  expect(result.current.total).toBe(12)
  expect(result.current.hasMore).toBe(false)
  expect(result.current.trips.map((t) => t.id)).toEqual(ids(1, 12))
})

test('loading more takes the lower total along with the trips it adds', async () => {
  vi.mocked(getPurchases).mockResolvedValueOnce({
    ...page(...ids(1, 12)),
    total: 14,
  })
  const { result } = renderStackHook({ listId: 'l1' })
  await waitFor(() => expect(result.current.hasMore).toBe(true))

  vi.mocked(getPurchases).mockResolvedValueOnce({
    ...page('t12', 't13'),
    total: 13,
  })
  await act(async () => result.current.loadMore())

  expect(result.current.total).toBe(13)
  expect(result.current.hasMore).toBe(false)
  expect(result.current.trips.map((t) => t.id)).toEqual(ids(1, 13))
})

test('loading more keeps its total when a trip was added on top meanwhile', async () => {
  vi.mocked(getPurchases).mockResolvedValueOnce({
    ...page(...ids(1, 12)),
    total: 13,
  })
  const { result } = renderStackHook({ listId: 'l1' })
  await waitFor(() => expect(result.current.hasMore).toBe(true))

  vi.mocked(getPurchases).mockResolvedValueOnce({
    ...page('t11', 't12', 't13'),
    total: 14,
  })
  await act(async () => result.current.loadMore())

  expect(result.current.total).toBe(13)
  expect(result.current.hasMore).toBe(false)
  expect(result.current.trips.map((t) => t.id)).toEqual(ids(1, 13))
})

test('a refresh after loading more still makes room for a trip added on top', async () => {
  vi.mocked(getPurchases).mockResolvedValueOnce({
    ...page(...ids(1, 12)),
    total: 13,
  })
  const { result } = renderStackHook({ listId: 'l1' })
  await waitFor(() => expect(result.current.hasMore).toBe(true))

  const stored = ['t0', ...ids(1, 13)]
  vi.mocked(getPurchases).mockImplementation(
    async (_getToken, _listId, { offset = 0, limit = 20 } = {}) => ({
      ...page(...stored.slice(offset, offset + limit)),
      total: stored.length,
    }),
  )
  await act(async () => result.current.loadMore())
  expect(result.current.trips.map((t) => t.id)).toEqual(ids(1, 13))

  await act(() => result.current.refresh())
  expect(result.current.trips.map((t) => t.id)).toEqual(stored)
})

test('loading more leaves the stack as it is when the answer brings nothing new', async () => {
  vi.mocked(getPurchases).mockResolvedValueOnce({
    ...page(...ids(1, 12)),
    total: 13,
  })
  const { result } = renderStackHook({ listId: 'l1' })
  await waitFor(() => expect(result.current.hasMore).toBe(true))
  const before = result.current.trips

  vi.mocked(getPurchases).mockResolvedValueOnce({ ...page('t12'), total: 13 })
  await act(async () => result.current.loadMore())

  expect(result.current.trips).toBe(before)
})

test('trips loaded late never replace the ones a refresh brought meanwhile', async () => {
  vi.mocked(getPurchases).mockResolvedValueOnce({
    ...page(...ids(1, 12)),
    total: 13,
  })
  const { result } = renderStackHook({ listId: 'l1' })
  await waitFor(() => expect(result.current.hasMore).toBe(true))

  const late = deferred<PurchasePage>()
  vi.mocked(getPurchases).mockReturnValueOnce(late.promise)
  act(() => result.current.loadMore())
  vi.mocked(getPurchases).mockResolvedValueOnce({
    ...page('t0', ...ids(1, 11)),
    total: 13,
  })
  await act(() => result.current.refresh())
  const refreshed = result.current.trips

  await act(async () => late.resolve({ ...page('t12'), total: 12 }))
  expect(result.current.trips).toBe(refreshed)
  expect(result.current.total).toBe(13)
})
