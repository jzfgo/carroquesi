import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { getPriceHistory } from '../lib/api'
import type { PriceHistoryResponse } from '../types'
import { usePriceHistory } from './usePriceHistory'

vi.mock('../lib/api', () => ({ getPriceHistory: vi.fn() }))

const getToken = () => Promise.resolve('t')
const named = (name: string): PriceHistoryResponse => ({
  entries: [],
  category: { id: name, name },
  store_order: [],
})

beforeEach(() => {
  vi.mocked(getPriceHistory).mockImplementation((_token, _list, itemId) =>
    Promise.resolve(named(itemId)),
  )
})

const renderFor = (itemId: string | null) =>
  renderHook(({ id }) => usePriceHistory(getToken, 'l1', id), {
    initialProps: { id: itemId },
  })

test('another line never shows the history of the one before', async () => {
  const { result, rerender } = renderFor('a')
  await waitFor(() => expect(result.current.history).toEqual(named('a')))
  rerender({ id: 'b' })
  expect(result.current.history).toBeNull()
  await waitFor(() => expect(result.current.history).toEqual(named('b')))
})

test('no line asks for nothing', async () => {
  const { result } = renderFor(null)
  expect(await result.current.reload()).toBeNull()
  expect(getPriceHistory).not.toHaveBeenCalled()
})

test('a late first answer does not undo a reload', async () => {
  let answerFirst: (history: PriceHistoryResponse) => void = () => {}
  vi.mocked(getPriceHistory).mockImplementationOnce(
    () => new Promise((resolve) => (answerFirst = resolve)),
  )
  const { result } = renderFor('a')
  await act(() => result.current.reload())
  await act(async () => answerFirst(named('stale')))
  expect(result.current.history).toEqual(named('a'))
})

test('a failed reload answers null and keeps what was there', async () => {
  const { result } = renderFor('a')
  await waitFor(() => expect(result.current.history).toEqual(named('a')))
  vi.mocked(getPriceHistory).mockRejectedValueOnce(new Error('offline'))
  await act(async () => expect(await result.current.reload()).toBeNull())
  expect(result.current.history).toEqual(named('a'))
})
