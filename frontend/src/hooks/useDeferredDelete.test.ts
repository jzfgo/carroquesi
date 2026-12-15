import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ListItem } from '../types'
import {
  COLLAPSE_DELETE_MS,
  UNDO_DELETE_MS,
  useDeferredDelete,
} from './useDeferredDelete'

const mockIsOnline = vi.fn(() => true)
vi.mock('../lib/connectivity', () => ({
  isOnline: () => mockIsOnline(),
}))

function makeItem(id: string, overrides: Partial<ListItem> = {}): ListItem {
  return {
    id,
    list_id: 'l1',
    name: `Item ${id}`,
    quantity: null,
    purchased_quantity: null,
    brand: null,
    stores: [],
    purchased: false,
    purchased_at: null,
    purchase_has_receipt: false,
    bought_by_weight: false,
    purchase_ends_at: null,
    ean: null,
    price: null,
    price_per: null,
    price_store: null,
    added_by: 'u1',
    created_at: '',
    updated_at: '',
    ...overrides,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  mockIsOnline.mockReturnValue(true)
})

afterEach(() => {
  vi.useRealTimers()
})

test('schedules an item in pendingIds and commits after 3 seconds', async () => {
  const onCommit = vi.fn(async () => {})
  const onOffline = vi.fn()
  const item = makeItem('i1')

  const { result } = renderHook(() =>
    useDeferredDelete({ listId: 'l1', onCommit, onOffline }),
  )

  act(() => {
    expect(result.current.schedule(item)).toBe(true)
  })
  expect(result.current.pendingIds.has('i1')).toBe(true)
  expect(onCommit).not.toHaveBeenCalled()

  act(() => {
    vi.advanceTimersByTime(UNDO_DELETE_MS - 1)
  })
  expect(onCommit).not.toHaveBeenCalled()
  expect(result.current.pendingIds.has('i1')).toBe(true)

  act(() => {
    vi.advanceTimersByTime(1)
  })
  expect(result.current.pendingIds.has('i1')).toBe(false)
  expect(result.current.collapsingIds.has('i1')).toBe(true)
  expect(onCommit).not.toHaveBeenCalled()

  await act(async () => {
    vi.advanceTimersByTime(COLLAPSE_DELETE_MS)
  })
  expect(result.current.collapsingIds.has('i1')).toBe(false)
  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(onCommit).toHaveBeenCalledWith(item)
})

test('tracks committingIds while onCommit promise is in flight', async () => {
  let resolveCommit!: () => void
  const onCommit = vi.fn(
    () =>
      new Promise<void>((r) => {
        resolveCommit = r
      }),
  )
  const item = makeItem('i1')

  const { result } = renderHook(() =>
    useDeferredDelete({ listId: 'l1', onCommit, onOffline: vi.fn() }),
  )

  act(() => {
    result.current.schedule(item)
    vi.advanceTimersByTime(UNDO_DELETE_MS + COLLAPSE_DELETE_MS)
  })

  expect(result.current.pendingIds.has('i1')).toBe(false)
  expect(result.current.collapsingIds.has('i1')).toBe(false)
  expect(result.current.committingIds.has('i1')).toBe(true)

  await act(async () => {
    resolveCommit()
  })

  expect(result.current.committingIds.has('i1')).toBe(false)
})

test('undo restores the item and never calls onCommit', () => {
  const onCommit = vi.fn()
  const item = makeItem('i1')

  const { result } = renderHook(() =>
    useDeferredDelete({ listId: 'l1', onCommit, onOffline: vi.fn() }),
  )

  act(() => {
    result.current.schedule(item)
  })
  expect(result.current.pendingIds.has('i1')).toBe(true)

  act(() => {
    vi.advanceTimersByTime(1500)
    result.current.undo('i1')
  })
  expect(result.current.pendingIds.has('i1')).toBe(false)

  act(() => {
    vi.advanceTimersByTime(UNDO_DELETE_MS * 2)
  })
  expect(onCommit).not.toHaveBeenCalled()
})

test('refuses to schedule when offline and calls onOffline', () => {
  mockIsOnline.mockReturnValue(false)
  const onCommit = vi.fn()
  const onOffline = vi.fn()

  const { result } = renderHook(() =>
    useDeferredDelete({ listId: 'l1', onCommit, onOffline }),
  )

  act(() => {
    expect(result.current.schedule(makeItem('i1'))).toBe(false)
  })
  expect(result.current.pendingIds.size).toBe(0)
  expect(onOffline).toHaveBeenCalledTimes(1)
  expect(onCommit).not.toHaveBeenCalled()
})

test('aborts commit and calls onOffline if connectivity drops during the undo window', () => {
  const onCommit = vi.fn()
  const onOffline = vi.fn()

  const { result } = renderHook(() =>
    useDeferredDelete({ listId: 'l1', onCommit, onOffline }),
  )

  act(() => {
    result.current.schedule(makeItem('i1'))
  })
  mockIsOnline.mockReturnValue(false)

  act(() => {
    vi.advanceTimersByTime(UNDO_DELETE_MS)
  })

  expect(result.current.pendingIds.has('i1')).toBe(false)
  expect(onOffline).toHaveBeenCalledTimes(1)
  expect(onCommit).not.toHaveBeenCalled()
})

test('scheduling the same item twice is idempotent', () => {
  const onCommit = vi.fn()
  const item = makeItem('i1')

  const { result } = renderHook(() =>
    useDeferredDelete({ listId: 'l1', onCommit, onOffline: vi.fn() }),
  )

  act(() => {
    expect(result.current.schedule(item)).toBe(true)
    expect(result.current.schedule(item)).toBe(true)
    vi.advanceTimersByTime(UNDO_DELETE_MS + COLLAPSE_DELETE_MS)
  })

  expect(onCommit).toHaveBeenCalledTimes(1)
})

test('flushes pending deletes on unmount when online', () => {
  const onCommit = vi.fn()
  const item = makeItem('i1')

  const { result, unmount } = renderHook(() =>
    useDeferredDelete({ listId: 'l1', onCommit, onOffline: vi.fn() }),
  )

  act(() => {
    result.current.schedule(item)
  })
  unmount()

  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(onCommit).toHaveBeenCalledWith(item)

  act(() => {
    vi.advanceTimersByTime(UNDO_DELETE_MS)
  })
  expect(onCommit).toHaveBeenCalledTimes(1)
})

test('does not flush pending deletes on unmount when offline and calls onOffline once', () => {
  const onCommit = vi.fn()
  const onOffline = vi.fn()

  const { result, unmount } = renderHook(() =>
    useDeferredDelete({ listId: 'l1', onCommit, onOffline }),
  )

  act(() => {
    result.current.schedule(makeItem('i1'))
    result.current.schedule(makeItem('i2'))
  })
  mockIsOnline.mockReturnValue(false)
  unmount()

  expect(onCommit).not.toHaveBeenCalled()
  expect(onOffline).toHaveBeenCalledTimes(1)
})

test('flushes and resets state when listId changes', () => {
  const onCommit = vi.fn()
  const item = makeItem('i1')

  const { result, rerender } = renderHook(
    ({ listId }) => useDeferredDelete({ listId, onCommit, onOffline: vi.fn() }),
    { initialProps: { listId: 'l1' } },
  )

  act(() => {
    result.current.schedule(item)
  })
  expect(result.current.pendingIds.has('i1')).toBe(true)

  rerender({ listId: 'l2' })

  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(onCommit).toHaveBeenCalledWith(item)
  expect(result.current.pendingIds.size).toBe(0)
})

test('flushes collapsing deletes on unmount when online', () => {
  const onCommit = vi.fn()
  const item = makeItem('i1')

  const { result, unmount } = renderHook(() =>
    useDeferredDelete({ listId: 'l1', onCommit, onOffline: vi.fn() }),
  )

  act(() => {
    result.current.schedule(item)
    vi.advanceTimersByTime(UNDO_DELETE_MS)
  })
  expect(result.current.collapsingIds.has('i1')).toBe(true)
  expect(onCommit).not.toHaveBeenCalled()

  unmount()
  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(onCommit).toHaveBeenCalledWith(item)
})

test('skips the collapsing phase under prefers-reduced-motion', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
    })),
  )
  try {
    const onCommit = vi.fn(async () => {})
    const item = makeItem('i1')

    const { result } = renderHook(() =>
      useDeferredDelete({ listId: 'l1', onCommit, onOffline: vi.fn() }),
    )

    act(() => {
      result.current.schedule(item)
    })

    await act(async () => {
      vi.advanceTimersByTime(UNDO_DELETE_MS)
    })
    expect(result.current.pendingIds.has('i1')).toBe(false)
    expect(result.current.collapsingIds.has('i1')).toBe(false)
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(item)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('undo is ignored once the row has entered the collapsing phase', async () => {
  const onCommit = vi.fn(async () => {})
  const item = makeItem('i1')

  const { result } = renderHook(() =>
    useDeferredDelete({ listId: 'l1', onCommit, onOffline: vi.fn() }),
  )

  act(() => {
    result.current.schedule(item)
    vi.advanceTimersByTime(UNDO_DELETE_MS)
  })
  expect(result.current.collapsingIds.has('i1')).toBe(true)

  act(() => {
    result.current.undo('i1')
  })
  expect(result.current.collapsingIds.has('i1')).toBe(true)

  await act(async () => {
    vi.advanceTimersByTime(COLLAPSE_DELETE_MS)
  })
  expect(result.current.collapsingIds.has('i1')).toBe(false)
  expect(onCommit).toHaveBeenCalledTimes(1)
})
