import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../lib/api'
import { ApiError } from '../lib/api'
import { loadCategories } from '../lib/categories'
import { reportRequestOutcome } from '../lib/connectivity'
import type { ListItem } from '../types'
import { useListItems } from './useListItems'

vi.mock('../lib/api')

const mockGetToken = vi.fn(async () => 'token')
const mockShowToast = vi.fn()

const item1: ListItem = {
  id: 'item-1',
  list_id: 'list-1',
  name: 'Leche',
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
  added_by: 'user-1',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const mockRawMembers = [
  {
    id: 'mem-1',
    user_id: 'user-1',
    list_id: 'list-1',
    display_name: 'Alice',
    photo_url: null,
    created_at: '',
  },
]

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.removeItem('cqs_list_cache_list-1')
  vi.mocked(api.getListItems).mockResolvedValue([item1] as never)
  vi.mocked(api.getListMembers).mockResolvedValue(mockRawMembers as never)
  vi.mocked(api.getListStores).mockResolvedValue([] as never)
  vi.mocked(api.getListUpdatedAt).mockResolvedValue({
    updated_at: '2026-01-01T00:00:00',
  } as never)
})

describe('useListItems — initial fetch', () => {
  it('starts in loading state', () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    expect(result.current.status).toBe('loading')
  })

  it('resolves to success with items and members', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current.items).toHaveLength(1)
    expect(result.current.items[0].name).toBe('Leche')
    expect(result.current.members.get('user-1')?.displayName).toBe('Alice')
    expect(result.current.members.get('user-1')?.photoUrl).toBeNull()
  })

  it('sets status to error when fetch fails', async () => {
    vi.mocked(api.getListItems).mockRejectedValue(new Error('Network'))
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('error'))
  })
})

describe('useListItems — togglePurchased', () => {
  it('optimistically flips purchased', async () => {
    vi.mocked(api.updateItem).mockResolvedValue({} as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    expect(result.current.items[0].purchased).toBe(true)
  })

  it('rolls back and shows toast on error', async () => {
    vi.mocked(api.updateItem).mockRejectedValue(new Error('Network'))
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    expect(result.current.items[0].purchased).toBe(false)
    expect(mockShowToast).toHaveBeenCalledWith(
      'No se pudo actualizar el producto',
    )
  })

  const utcAgo = (msAgo: number) => new Date(Date.now() - msAgo).toISOString()
  const TWO_DAYS = 48 * 60 * 60 * 1000

  it('refuses to unpurchase from an ended trip once the write grace expired', async () => {
    const stale: ListItem = {
      ...item1,
      purchased: true,
      purchased_at: utcAgo(TWO_DAYS),
      purchase_ends_at: utcAgo(TWO_DAYS - 60 * 60 * 1000),
      updated_at: utcAgo(TWO_DAYS),
    }
    vi.mocked(api.getListItems).mockResolvedValue([stale] as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    expect(api.updateItem).not.toHaveBeenCalled()
    expect(result.current.items[0].purchased).toBe(true)
    expect(mockShowToast).toHaveBeenCalledWith(
      'No se puede desmarcar un producto comprado en otro día',
    )
  })

  it('reads the write grace from timestamps that carry a zone suffix', async () => {
    const awareUtc = (msAgo: number) =>
      new Date(Date.now() - msAgo).toISOString()
    const backdated: ListItem = {
      ...item1,
      purchased: true,
      purchased_at: awareUtc(TWO_DAYS),
      purchase_ends_at: awareUtc(TWO_DAYS - 60 * 60 * 1000),
      updated_at: awareUtc(60 * 1000),
    }
    vi.mocked(api.getListItems).mockResolvedValue([backdated] as never)
    vi.mocked(api.updateItem).mockResolvedValue({} as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    expect(mockShowToast).not.toHaveBeenCalled()
    expect(api.updateItem).toHaveBeenCalled()
    expect(result.current.items[0].purchased).toBe(false)
  })

  it('allows unpurchasing a backdated purchase while the write grace holds', async () => {
    const backdated: ListItem = {
      ...item1,
      purchased: true,
      purchased_at: utcAgo(TWO_DAYS),
      purchase_ends_at: utcAgo(TWO_DAYS - 60 * 60 * 1000),
      updated_at: utcAgo(60 * 1000),
    }
    vi.mocked(api.getListItems).mockResolvedValue([backdated] as never)
    vi.mocked(api.updateItem).mockResolvedValue({} as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    expect(result.current.items[0].purchased).toBe(false)
    expect(api.updateItem).toHaveBeenCalledWith(
      mockGetToken,
      'list-1',
      'item-1',
      {
        purchased: false,
      },
    )
  })
})

describe('useListItems — addItem', () => {
  it('replaces temp item with real item on success', async () => {
    const realItem: ListItem = {
      ...item1,
      id: 'item-real',
      name: 'Leche Real',
    }
    vi.mocked(api.createItem).mockResolvedValue(realItem as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    let created: ListItem | null = null
    await act(async () => {
      created = await result.current.addItem({
        name: 'Leche Real',
        quantity: null,
        brand: null,
        stores: [],
      })
    })

    const newItem = result.current.items.find((i) => i.id === 'item-real')
    expect(newItem?.id).toBe('item-real')
    expect(newItem?.name).toBe('Leche Real')
    expect(created).toEqual(realItem)
  })

  it('sends a typed format with the new item', async () => {
    vi.mocked(api.createItem).mockResolvedValue(item1 as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    const pack = { count: 6, content: 1.5, unit: 'l' as const }

    await act(async () => {
      await result.current.addItem({
        name: 'Agua',
        quantity: null,
        brand: null,
        stores: [],
        pack,
      })
    })

    expect(api.createItem).toHaveBeenCalledWith(
      mockGetToken,
      'list-1',
      expect.objectContaining({ name: 'Agua', pack }),
    )
  })

  it('removes temp item and shows toast on error', async () => {
    vi.mocked(api.createItem).mockRejectedValue(new Error('Network'))
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    const initialLength = result.current.items.length

    await act(async () => {
      await result.current.addItem({
        name: 'Mantequilla',
        quantity: null,
        brand: null,
        stores: [],
      })
    })

    expect(result.current.items).toHaveLength(initialLength)
    expect(mockShowToast).toHaveBeenCalledWith('No se pudo añadir el producto')
  })

  it('blocks duplicate name (case- and accent-insensitive) and shows toast without calling API', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    let created: ListItem | null = item1
    await act(async () => {
      created = await result.current.addItem({
        name: 'LÉCHE',
        quantity: null,
        brand: null,
        stores: [],
      })
    })

    expect(api.createItem).not.toHaveBeenCalled()
    expect(mockShowToast).toHaveBeenCalledWith('Ya está en la lista')
    expect(created).toBeNull()
  })

  it('blocks a duplicate name that differs only in inner spaces', async () => {
    vi.mocked(api.getListItems).mockResolvedValue([
      { ...item1, name: 'Pan integral' },
    ] as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.addItem({
        name: 'pan   integral',
        quantity: null,
        brand: null,
        stores: [],
      })
    })

    expect(api.createItem).not.toHaveBeenCalled()
    expect(mockShowToast).toHaveBeenCalledWith('Ya está en la lista')
  })

  it('blocks duplicate EAN and shows toast without calling API', async () => {
    const itemWithEan: ListItem = { ...item1, ean: '1234567890123' }
    vi.mocked(api.getListItems).mockResolvedValue([itemWithEan] as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.addItem({
        name: 'Otro',
        quantity: null,
        brand: null,
        stores: [],
        ean: '1234567890123',
      })
    })

    expect(api.createItem).not.toHaveBeenCalled()
    expect(mockShowToast).toHaveBeenCalledWith('Ya está en la lista')
  })

  it('allows re-adding a name that exists only in purchased items', async () => {
    const purchasedItem: ListItem = {
      ...item1,
      purchased: true,
      purchased_at: '2026-01-01T10:00:00',
    }
    vi.mocked(api.getListItems).mockResolvedValue([purchasedItem] as never)
    const realItem: ListItem = { ...item1, id: 'item-new' }
    vi.mocked(api.createItem).mockResolvedValue(realItem as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.addItem({
        name: 'Leche',
        quantity: null,
        brand: null,
        stores: [],
      })
    })

    expect(api.createItem).toHaveBeenCalled()
    expect(mockShowToast).not.toHaveBeenCalled()
  })

  it('shows "Ya está en la lista" toast on 409 from API (race condition)', async () => {
    const apiErr = new ApiError(409, 'Item already in list')
    apiErr.status = 409
    vi.mocked(api.createItem).mockRejectedValue(apiErr)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    const initialLength = result.current.items.length

    await act(async () => {
      await result.current.addItem({
        name: 'Producto Nuevo',
        quantity: null,
        brand: null,
        stores: [],
      })
    })

    expect(result.current.items).toHaveLength(initialLength)
    expect(mockShowToast).toHaveBeenCalledWith('Ya está en la lista')
  })
})

describe('useListItems — polling', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(document, 'visibilityState', {
      get: () => 'visible',
      configurable: true,
    })
  })

  it('re-fetches items when updated_at timestamp changes', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })

    const updatedItem: ListItem = { ...item1, name: 'Leche Updated' }
    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-02T00:00:00',
    } as never)
    vi.mocked(api.getListItems).mockResolvedValue([updatedItem] as never)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })

    expect(result.current.items[0].name).toBe('Leche Updated')
    expect(vi.mocked(api.getListMembers)).toHaveBeenCalledTimes(1)
  })

  it('skips the poll tick when the tab is hidden', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    const callsBefore = vi.mocked(api.getListUpdatedAt).mock.calls.length

    Object.defineProperty(document, 'visibilityState', {
      get: () => 'hidden',
      configurable: true,
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })

    expect(vi.mocked(api.getListUpdatedAt).mock.calls.length).toBe(callsBefore)
  })

  it('immediately polls when the tab becomes visible again', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    Object.defineProperty(document, 'visibilityState', {
      get: () => 'hidden',
      configurable: true,
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })

    const updatedItem: ListItem = { ...item1, name: 'Leche Catch-Up' }
    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-02T00:00:00',
    } as never)
    vi.mocked(api.getListItems).mockResolvedValue([updatedItem] as never)

    Object.defineProperty(document, 'visibilityState', {
      get: () => 'visible',
      configurable: true,
    })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })

    await waitFor(() =>
      expect(result.current.items[0].name).toBe('Leche Catch-Up'),
    )
  })
})

describe('useListItems — stale-while-revalidate cache', () => {
  it('renders cached items immediately before fetch resolves', async () => {
    const cached = {
      items: [{ ...item1, name: 'Cached Leche' }],
      members: mockRawMembers,
    }
    localStorage.setItem('cqs_list_cache_list-1', JSON.stringify(cached))

    let resolveItems!: (v: unknown) => void
    vi.mocked(api.getListItems).mockReturnValue(
      new Promise((r) => {
        resolveItems = r
      }),
    )

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )

    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current.items[0].name).toBe('Cached Leche')

    resolveItems([item1] as never)
    await waitFor(() => expect(result.current.items[0].name).toBe('Leche'))

    localStorage.removeItem('cqs_list_cache_list-1')
  })

  it('saves fresh data to cache after successful fetch', async () => {
    localStorage.removeItem('cqs_list_cache_list-1')
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    const raw = localStorage.getItem('cqs_list_cache_list-1')
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw!) as { items: ListItem[] }
    expect(parsed.items[0].name).toBe('Leche')
    localStorage.removeItem('cqs_list_cache_list-1')
  })

  it('shows cached data on network error instead of error state', async () => {
    const cached = {
      items: [{ ...item1, name: 'Cached Leche' }],
      members: mockRawMembers,
    }
    localStorage.setItem('cqs_list_cache_list-1', JSON.stringify(cached))

    vi.mocked(api.getListItems).mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    vi.mocked(api.getListMembers).mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    vi.mocked(api.getListUpdatedAt).mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current.items[0].name).toBe('Cached Leche')

    localStorage.removeItem('cqs_list_cache_list-1')
  })
})

describe('useListItems — store registry', () => {
  it('resolves any spelling variant to the canonical display name', async () => {
    vi.mocked(api.getListStores).mockResolvedValue([
      { store_key: 'ahorramas', display_name: 'Ahorramas' },
    ] as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    expect(result.current.displayStore('Ahorra Más')).toBe('Ahorramas')
    expect(result.current.displayStore('AHORRAMAS')).toBe('Ahorramas')
    expect(result.current.displayStore('Frutería de Ana')).toBe(
      'Frutería de Ana',
    )
  })

  it('applyStoreRename echoes the new label without a refetch', async () => {
    vi.mocked(api.getListStores).mockResolvedValue([
      { store_key: 'ahorramas', display_name: 'Ahorra Más' },
    ] as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    act(() => {
      result.current.applyStoreRename('ahorramas', 'Ahorramas')
    })

    expect(result.current.displayStore('ahorra más')).toBe('Ahorramas')
    expect(result.current.storeEntries).toEqual([
      { store_key: 'ahorramas', display_name: 'Ahorramas' },
    ])
  })

  it('caches store entries and paints them before the network answers', async () => {
    vi.mocked(api.getListStores).mockResolvedValue([
      { store_key: 'lidl', display_name: 'Lidl' },
    ] as never)
    const first = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(first.result.current.status).toBe('success'))
    first.unmount()

    const raw = localStorage.getItem('cqs_list_cache_list-1')
    expect(JSON.parse(raw!).stores).toEqual([
      { store_key: 'lidl', display_name: 'Lidl' },
    ])

    vi.mocked(api.getListStores).mockReturnValue(new Promise(() => {}) as never)
    vi.mocked(api.getListItems).mockReturnValue(new Promise(() => {}) as never)
    const second = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(second.result.current.status).toBe('success'))
    expect(second.result.current.displayStore('LIDL')).toBe('Lidl')

    localStorage.removeItem('cqs_list_cache_list-1')
  })
})

describe('useListItems — errors roll back the optimistic write', () => {
  it('addItem: removes temp item on network error', async () => {
    vi.mocked(api.getListItems).mockResolvedValue([item1] as never)
    vi.mocked(api.createItem).mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current.items).toHaveLength(1)

    await act(async () => {
      await result.current.addItem({
        name: 'Nueva',
        quantity: null,
        brand: null,
        stores: [],
      })
    })

    expect(result.current.items).toHaveLength(1)
    expect(mockShowToast).toHaveBeenCalledWith('No se pudo añadir el producto')
  })

  it('addItem: removes temp item on server error (ApiError)', async () => {
    vi.mocked(api.getListItems).mockResolvedValue([item1] as never)
    vi.mocked(api.createItem).mockRejectedValue(
      new ApiError(500, 'Server Error'),
    )

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.addItem({
        name: 'Nueva',
        quantity: null,
        brand: null,
        stores: [],
      })
    })

    expect(result.current.items).toHaveLength(1)
  })

  it('togglePurchased: rolls back on network error', async () => {
    vi.mocked(api.getListItems).mockResolvedValue([item1] as never)
    vi.mocked(api.updateItem).mockRejectedValue(
      new TypeError('Failed to fetch'),
    )

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    expect(result.current.items[0].purchased).toBe(false)
    expect(mockShowToast).toHaveBeenCalledWith(
      'No se pudo actualizar el producto',
    )
  })

  it('togglePurchased: rolls back on server error', async () => {
    vi.mocked(api.getListItems).mockResolvedValue([item1] as never)
    vi.mocked(api.updateItem).mockRejectedValue(
      new ApiError(422, 'Unprocessable'),
    )

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    expect(result.current.items[0].purchased).toBe(false)
  })
})

const item2: ListItem = { ...item1, id: 'item-2', name: 'Pan' }

describe('useListItems — a read that lands after a write', () => {
  beforeEach(() => {
    vi.mocked(api.updateItem).mockResolvedValue(undefined as never)
    vi.mocked(api.deleteItem).mockResolvedValue(undefined as never)
  })

  function pendingItemsRead() {
    let resolve!: (items: ListItem[]) => void
    vi.mocked(api.getListItems).mockReturnValue(
      new Promise<ListItem[]>((r) => {
        resolve = r
      }) as never,
    )
    return (first: ListItem = item1) => resolve([first, item2])
  }

  function seedCache() {
    localStorage.setItem(
      'cqs_list_cache_list-1',
      JSON.stringify({ items: [item1], members: mockRawMembers }),
    )
  }

  it('keeps a purchase made while the initial read was in flight', async () => {
    seedCache()
    const landRead = pendingItemsRead()

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })
    expect(result.current.items[0].purchased).toBe(true)

    act(() => landRead())
    await waitFor(() => expect(result.current.items).toHaveLength(2))

    expect(result.current.items.find((i) => i.id === 'item-1')?.purchased).toBe(
      true,
    )
  })

  it('keeps an item added while the initial read was in flight', async () => {
    seedCache()
    const landRead = pendingItemsRead()
    vi.mocked(api.createItem).mockResolvedValue({
      ...item1,
      id: 'item-3',
      name: 'Huevos',
    } as never)

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    await act(async () => {
      await result.current.addItem({
        name: 'Huevos',
        quantity: null,
        brand: null,
        stores: [],
        ean: null,
      })
    })

    act(() => landRead())
    await waitFor(() => expect(result.current.items).toHaveLength(3))

    expect(result.current.items.map((i) => i.name)).toContain('Huevos')
  })

  it('keeps a removal made while the initial read was in flight', async () => {
    seedCache()
    const landRead = pendingItemsRead()

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    await act(async () => {
      await result.current.removeItem('item-1')
    })
    expect(result.current.items).toHaveLength(0)

    act(() => landRead())
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    expect(result.current.items[0].id).toBe('item-2')
  })

  it('keeps a price saved while the initial read was in flight', async () => {
    seedCache()
    const landRead = pendingItemsRead()
    vi.mocked(api.updateItem).mockImplementation(
      async (_token, _list, _id, patch) =>
        ({ ...result.current.items[0], ...patch }) as ListItem,
    )

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    await act(async () => {
      await result.current.correctItem('item-1', {
        price: 1.5,
        price_per: null,
      })
    })
    expect(result.current.items[0].price).toBe(1.5)

    act(() => landRead())
    await waitFor(() => expect(result.current.items).toHaveLength(2))

    expect(result.current.items.find((i) => i.id === 'item-1')?.price).toBe(1.5)
  })

  it('caches what is on screen, not the read the write raced', async () => {
    seedCache()
    const landRead = pendingItemsRead()

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    act(() => landRead())
    await waitFor(() => expect(result.current.items).toHaveLength(2))

    const cached = JSON.parse(
      localStorage.getItem('cqs_list_cache_list-1') as string,
    ) as { items: ListItem[]; members: unknown[] }
    expect(cached.items.find((i) => i.id === 'item-1')?.purchased).toBe(true)
    expect(cached.members).toHaveLength(1)
  })

  it('does not cache one list under the key of the next one', async () => {
    localStorage.removeItem('cqs_list_cache_list-2')

    const { result, rerender } = renderHook(
      ({ id }) => useListItems(id, mockGetToken, mockShowToast),
      { initialProps: { id: 'list-1' } },
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    pendingItemsRead()
    rerender({ id: 'list-2' })
    await waitFor(() => expect(api.getListItems).toHaveBeenCalledTimes(2))

    expect(localStorage.getItem('cqs_list_cache_list-2')).toBeNull()
  })

  it('does not carry a written item into the list opened next', async () => {
    localStorage.removeItem('cqs_list_cache_list-2')

    const { result, rerender } = renderHook(
      ({ id }) => useListItems(id, mockGetToken, mockShowToast),
      { initialProps: { id: 'list-1' } },
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    let ackUpdate!: () => void
    vi.mocked(api.updateItem).mockReturnValue(
      new Promise<void>((r) => {
        ackUpdate = () => r()
      }) as never,
    )
    let toggle!: Promise<void>
    await act(async () => {
      toggle = result.current.togglePurchased('item-1')
      await Promise.resolve()
    })

    let landRead!: (items: ListItem[]) => void
    vi.mocked(api.getListItems).mockReturnValue(
      new Promise<ListItem[]>((r) => {
        landRead = r
      }) as never,
    )
    rerender({ id: 'list-2' })
    await waitFor(() => expect(api.getListItems).toHaveBeenCalledTimes(2))

    await act(async () => {
      ackUpdate()
      await toggle
    })

    const otherList: ListItem = {
      ...item1,
      id: 'item-9',
      list_id: 'list-2',
      name: 'Arroz',
    }
    await act(async () => landRead([otherList]))
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    expect(result.current.items[0].id).toBe('item-9')
    const cached = JSON.parse(
      localStorage.getItem('cqs_list_cache_list-2') as string,
    ) as { items: ListItem[] }
    expect(cached.items.map((i) => i.id)).toEqual(['item-9'])
  })

  it('reads again when a write raced the read, to pick up what it dropped', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      seedCache()
      let landRead!: (items: ListItem[]) => void
      vi.mocked(api.getListItems).mockReturnValue(
        new Promise<ListItem[]>((r) => {
          landRead = r
        }) as never,
      )

      const { result } = renderHook(() =>
        useListItems('list-1', mockGetToken, mockShowToast),
      )
      await waitFor(() => expect(result.current.items).toHaveLength(1))

      await act(async () => {
        await result.current.togglePurchased('item-1')
      })

      await act(async () => landRead([{ ...item1, name: 'Leche entera' }]))
      await waitFor(() => expect(result.current.items[0].purchased).toBe(true))
      expect(result.current.items[0].name).toBe('Leche')

      vi.mocked(api.getListItems).mockResolvedValue([
        { ...item1, name: 'Leche entera', purchased: true },
      ] as never)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
      })

      await waitFor(() =>
        expect(result.current.items[0].name).toBe('Leche entera'),
      )
      expect(result.current.items[0].purchased).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps asking for the re-read when the poll that owed it failed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      seedCache()
      let landRead!: (items: ListItem[]) => void
      vi.mocked(api.getListItems).mockReturnValue(
        new Promise<ListItem[]>((r) => {
          landRead = r
        }) as never,
      )

      const { result } = renderHook(() =>
        useListItems('list-1', mockGetToken, mockShowToast),
      )
      await waitFor(() => expect(result.current.items).toHaveLength(1))

      await act(async () => {
        await result.current.togglePurchased('item-1')
      })
      await act(async () => landRead([{ ...item1, name: 'Leche entera' }]))
      await waitFor(() => expect(result.current.items[0].purchased).toBe(true))

      vi.mocked(api.getListItems).mockRejectedValue(new Error('Network'))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
      })
      expect(result.current.items[0].name).toBe('Leche')

      vi.mocked(api.getListItems).mockResolvedValue([
        { ...item1, name: 'Leche entera', purchased: true },
      ] as never)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
      })

      await waitFor(() =>
        expect(result.current.items[0].name).toBe('Leche entera'),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads again when a write settled inside the poll read', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { result } = renderHook(() =>
        useListItems('list-1', mockGetToken, mockShowToast),
      )
      await waitFor(() => expect(result.current.status).toBe('success'))

      let ackUpdate!: () => void
      vi.mocked(api.updateItem).mockReturnValue(
        new Promise<void>((r) => {
          ackUpdate = () => r()
        }) as never,
      )
      let toggle!: Promise<void>
      await act(async () => {
        toggle = result.current.togglePurchased('item-1')
        await Promise.resolve()
      })

      let landPoll!: (items: ListItem[]) => void
      vi.mocked(api.getListItems).mockReturnValue(
        new Promise<ListItem[]>((r) => {
          landPoll = r
        }) as never,
      )
      vi.mocked(api.getListUpdatedAt).mockResolvedValue({
        updated_at: '2026-01-02T00:00:00',
      } as never)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
      })
      await waitFor(() => expect(api.getListItems).toHaveBeenCalledTimes(2))

      await act(async () => {
        ackUpdate()
        await toggle
      })
      await act(async () =>
        landPoll([{ ...item1, name: 'Leche entera', purchased: true }]),
      )
      await waitFor(() => expect(result.current.items[0].purchased).toBe(true))
      expect(result.current.items[0].name).toBe('Leche')

      vi.mocked(api.getListItems).mockResolvedValue([
        { ...item1, name: 'Leche entera', purchased: true },
      ] as never)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
      })

      await waitFor(() =>
        expect(result.current.items[0].name).toBe('Leche entera'),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('a read no write raced asks no second read', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const { result } = renderHook(() =>
        useListItems('list-1', mockGetToken, mockShowToast),
      )
      await waitFor(() => expect(result.current.status).toBe('success'))

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000)
      })

      expect(api.getListUpdatedAt).toHaveBeenCalledTimes(2)
      expect(api.getListItems).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not cache a list whose items belong to another one', async () => {
    localStorage.setItem(
      'cqs_list_cache_list-2',
      JSON.stringify({
        items: [{ ...item1, id: 'item-8', list_id: 'list-2', name: 'Arroz' }],
        members: mockRawMembers,
      }),
    )

    const { result, rerender } = renderHook(
      ({ id }) => useListItems(id, mockGetToken, mockShowToast),
      { initialProps: { id: 'list-1' } },
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    vi.mocked(api.getListItems).mockRejectedValue(new Error('Network'))
    rerender({ id: 'list-2' })
    await waitFor(() => expect(result.current.items[0].id).toBe('item-8'))

    localStorage.removeItem('cqs_list_cache_list-1')
    rerender({ id: 'list-1' })
    await waitFor(() => expect(api.getListItems).toHaveBeenCalledTimes(3))

    expect(localStorage.getItem('cqs_list_cache_list-1')).toBeNull()
  })

  it('does not duplicate an added item the read already carried', async () => {
    seedCache()
    const landRead = pendingItemsRead()
    let ackCreate!: (created: ListItem) => void
    vi.mocked(api.createItem).mockReturnValue(
      new Promise<ListItem>((r) => {
        ackCreate = r
      }) as never,
    )

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    let add!: Promise<ListItem | null>
    await act(async () => {
      add = result.current.addItem({
        name: 'Pan',
        quantity: null,
        brand: null,
        stores: [],
      })
      await Promise.resolve()
    })
    expect(result.current.items).toHaveLength(2)

    act(() => landRead())
    await waitFor(() => expect(result.current.items).toHaveLength(3))

    await act(async () => {
      ackCreate(item2)
      await add
    })

    expect(result.current.items.filter((i) => i.id === 'item-2')).toHaveLength(
      1,
    )
  })

  it('applies the read when no write raced it', async () => {
    seedCache()
    const landRead = pendingItemsRead()

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    act(() => landRead())
    await waitFor(() => expect(result.current.items).toHaveLength(2))

    expect(result.current.items.find((i) => i.id === 'item-1')?.purchased).toBe(
      false,
    )
  })
})

describe('useListItems — a poll that lands after a write settles', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => vi.useRealTimers())

  it('keeps a purchase acknowledged while the poll was in flight', async () => {
    let ackUpdate!: () => void
    vi.mocked(api.updateItem).mockReturnValue(
      new Promise<void>((r) => {
        ackUpdate = () => r()
      }) as never,
    )

    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    let toggle!: Promise<void>
    await act(async () => {
      toggle = result.current.togglePurchased('item-1')
      await Promise.resolve()
    })
    expect(result.current.items[0].purchased).toBe(true)

    let landPoll!: (items: ListItem[]) => void
    vi.mocked(api.getListItems).mockReturnValue(
      new Promise<ListItem[]>((r) => {
        landPoll = r
      }) as never,
    )
    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-02T00:00:00',
    } as never)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    await waitFor(() => expect(api.getListItems).toHaveBeenCalledTimes(2))

    await act(async () => {
      ackUpdate()
      await toggle
    })

    await act(async () => landPoll([item1, item2]))
    await waitFor(() => expect(result.current.items).toHaveLength(2))

    expect(result.current.items.find((i) => i.id === 'item-1')?.purchased).toBe(
      true,
    )
  })
})

describe('useListItems — offline guard', () => {
  beforeEach(() => {
    reportRequestOutcome(true)
    vi.mocked(api.getListItems).mockResolvedValue([item1] as never)
    vi.mocked(api.createItem).mockClear()
    vi.mocked(api.updateItem).mockClear()
  })

  it('addItem: refuses with a toast and touches nothing', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    reportRequestOutcome(false)
    await act(async () => {
      await result.current.addItem({
        name: 'Nueva',
        quantity: null,
        brand: null,
        stores: [],
      })
    })

    expect(result.current.items).toHaveLength(1)
    expect(api.createItem).not.toHaveBeenCalled()
    expect(mockShowToast).toHaveBeenCalledWith('Sin conexión')
  })

  it('togglePurchased: refuses with a toast and touches nothing', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    reportRequestOutcome(false)
    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    expect(result.current.items[0].purchased).toBe(false)
    expect(api.updateItem).not.toHaveBeenCalled()
    expect(mockShowToast).toHaveBeenCalledWith('Sin conexión')
  })
})

describe('useListItems — list-gone suspicion', () => {
  const onListSuspect = vi.fn()

  function apiError(status: number) {
    const err = new ApiError(status, 'answer')
    err.status = status
    return err
  }

  beforeEach(() => {
    reportRequestOutcome(true)
  })

  function renderWithSuspect() {
    return renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast, onListSuspect),
    )
  }

  it('reports a 404 write answer', async () => {
    vi.mocked(api.updateItem).mockRejectedValue(apiError(404))
    const { result } = renderWithSuspect()
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    expect(onListSuspect).toHaveBeenCalled()
  })

  it('reports a 403 answer to a create', async () => {
    vi.mocked(api.createItem).mockRejectedValue(apiError(403))
    const { result } = renderWithSuspect()
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.addItem({
        name: 'Nueva',
        quantity: null,
        brand: null,
        stores: [],
      })
    })

    expect(onListSuspect).toHaveBeenCalled()
  })

  it('a new price drops «Antes» at once, and a cleared one its store too', async () => {
    vi.mocked(api.getListItems).mockResolvedValue([
      {
        ...item1,
        price: 8.82,
        price_per: 'KILOGRAM',
        price_before: 12.6,
        price_store: 'Lidl',
      },
    ])
    vi.mocked(api.updateItem).mockImplementation(() => new Promise(() => {}))
    const { result } = renderWithSuspect()
    await waitFor(() => expect(result.current.status).toBe('success'))

    act(() => {
      void result.current.correctItem('item-1', { brand: 'Río' })
    })
    expect(result.current.items[0].price_before).toBe(12.6)

    act(() => {
      void result.current.correctItem('item-1', { price: 9, price_per: null })
    })
    expect(result.current.items[0]).toMatchObject({
      price: 9,
      price_before: null,
      price_store: 'Lidl',
    })

    act(() => {
      void result.current.correctItem('item-1', {
        price: null,
        price_per: null,
      })
    })
    expect(result.current.items[0]).toMatchObject({
      price: null,
      price_store: null,
    })
  })

  it('stays quiet on a network failure or a server error', async () => {
    vi.mocked(api.updateItem).mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    )
    vi.mocked(api.updateItem).mockRejectedValueOnce(apiError(500))
    const { result } = renderWithSuspect()
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.togglePurchased('item-1')
    })
    await act(async () => {
      await result.current.togglePurchased('item-1')
    })

    expect(onListSuspect).not.toHaveBeenCalled()
  })

  it('reports a typed 404 from the poll, not a poll blip', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderWithSuspect()
    await waitFor(() => expect(result.current.status).toBe('success'))

    vi.mocked(api.getListUpdatedAt).mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(onListSuspect).not.toHaveBeenCalled()

    vi.mocked(api.getListUpdatedAt).mockRejectedValueOnce(apiError(404))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(onListSuspect).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})

describe('useListItems — correctItem', () => {
  const SIX = { count: 6, content: 1, unit: 'l' as const }

  beforeEach(() => {
    reportRequestOutcome(true)
    vi.mocked(api.getListItems).mockResolvedValue([item1] as never)
  })

  it('paints the patch, then the server answer that may fill more', async () => {
    const saved: ListItem = {
      ...item1,
      ean: '8480000118325',
      brand: 'Hacendado',
      pack: SIX,
      pack_source: 'openfoodfacts',
    }
    vi.mocked(api.updateItem).mockResolvedValue(saved as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    let ok: ListItem | null | undefined
    await act(async () => {
      ok = await result.current.correctItem('item-1', {
        ean: '8480000118325',
        brand: 'Hacendado',
      })
    })

    expect(ok).toEqual(saved)
    expect(api.updateItem).toHaveBeenCalledWith(
      mockGetToken,
      'list-1',
      'item-1',
      { ean: '8480000118325', brand: 'Hacendado', stores: ['Mercadona'] },
    )
    expect(result.current.items[0]).toEqual(saved)
  })

  it('paints a picked category as a typed one until the server answers', async () => {
    vi.mocked(api.getListItems).mockResolvedValue([
      {
        ...item1,
        category: { id: 'en:milks', name: 'Leches' },
        category_source: 'ai',
      },
    ] as never)
    vi.mocked(api.updateItem).mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    act(() => {
      void result.current.correctItem('item-1', { category: 'en:milks' })
    })

    expect(result.current.items[0]).toMatchObject({
      category: { id: 'en:milks', name: 'Leches' },
      category_source: 'typed',
    })
  })

  it('names another picked category from the vocabulary', async () => {
    vi.mocked(api.getCategories).mockResolvedValue([
      { id: 'en:waters', name: 'Aguas' },
    ])
    await loadCategories(mockGetToken)
    vi.mocked(api.getListItems).mockResolvedValue([
      {
        ...item1,
        category: { id: 'en:milks', name: 'Leches' },
        category_source: 'ai',
      },
    ] as never)
    vi.mocked(api.updateItem).mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    act(() => {
      void result.current.correctItem('item-1', { category: 'en:waters' })
    })

    expect(result.current.items[0]).toMatchObject({
      category: { id: 'en:waters', name: 'Aguas' },
      category_source: 'typed',
    })
  })

  it('leaves stores alone when the patch fills no brand', async () => {
    vi.mocked(api.updateItem).mockResolvedValue(item1 as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.correctItem('item-1', { ean: '8480000118325' })
    })

    expect(api.updateItem).toHaveBeenCalledWith(
      mockGetToken,
      'list-1',
      'item-1',
      { ean: '8480000118325' },
    )
  })

  it('adds an own brand store to the stores the patch sends', async () => {
    vi.mocked(api.updateItem).mockResolvedValue(item1 as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.correctItem('item-1', {
        brand: 'Hacendado',
        stores: ['Lidl'],
      })
    })

    expect(api.updateItem).toHaveBeenCalledWith(
      mockGetToken,
      'list-1',
      'item-1',
      { brand: 'Hacendado', stores: ['Lidl', 'Mercadona'] },
    )
  })

  it('leaves stores alone when the own brand store is already there', async () => {
    vi.mocked(api.updateItem).mockResolvedValue(item1 as never)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await act(async () => {
      await result.current.correctItem('item-1', {
        brand: 'Hacendado',
        stores: ['mercadona'],
      })
    })

    expect(api.updateItem).toHaveBeenCalledWith(
      mockGetToken,
      'list-1',
      'item-1',
      { brand: 'Hacendado', stores: ['mercadona'] },
    )
  })

  it('reverts, says so and answers null on API failure', async () => {
    vi.mocked(api.updateItem).mockRejectedValue(new Error('boom'))
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    let ok: ListItem | null | undefined
    await act(async () => {
      ok = await result.current.correctItem('item-1', { ean: '8480000118325' })
    })

    expect(ok).toBeNull()
    expect(result.current.items[0].ean).toBe(item1.ean)
    expect(mockShowToast).toHaveBeenCalledWith(
      'No se pudo actualizar el producto',
    )
  })

  it('refuses offline with a toast and touches nothing', async () => {
    vi.mocked(api.updateItem).mockClear()
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    reportRequestOutcome(false)
    let ok: ListItem | null | undefined
    await act(async () => {
      ok = await result.current.correctItem('item-1', { ean: '8480000118325' })
    })

    expect(ok).toBeNull()
    expect(api.updateItem).not.toHaveBeenCalled()
    expect(mockShowToast).toHaveBeenCalledWith('Sin conexión')
    reportRequestOutcome(true)
  })
})

describe('useListItems — shared refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    reportRequestOutcome(true)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const renderWithStack = async (refreshStack: () => Promise<void>) => {
    const statuses: string[] = []
    const { result } = renderHook(() => {
      const hook = useListItems(
        'list-1',
        mockGetToken,
        mockShowToast,
        undefined,
        { refresh: refreshStack, needsRefresh: () => false },
      )
      statuses.push(hook.status)
      return hook
    })
    await waitFor(() => expect(result.current.status).toBe('success'))
    return { result, statuses }
  }

  const tick = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })

  it('refreshes the stack when the poll sees a change, and only then', async () => {
    const refreshStack = vi.fn(async () => {})
    await renderWithStack(refreshStack)
    await tick()
    expect(refreshStack).not.toHaveBeenCalled()

    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-02T00:00:00',
    } as never)
    await tick()
    expect(refreshStack).toHaveBeenCalledTimes(1)
    await tick()
    expect(refreshStack).toHaveBeenCalledTimes(1)
  })

  it('tries again on the next poll when the stack read failed', async () => {
    const refreshStack = vi.fn<() => Promise<void>>()
    refreshStack.mockRejectedValueOnce(new Error('Network'))
    refreshStack.mockResolvedValue(undefined)
    await renderWithStack(refreshStack)
    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-02T00:00:00',
    } as never)
    await tick()
    await tick()
    await tick()
    expect(refreshStack).toHaveBeenCalledTimes(2)
  })

  it('a tick waits for a slow refresh instead of starting another', async () => {
    let land: () => void = () => {}
    const refreshStack = vi.fn<() => Promise<void>>()
    refreshStack.mockImplementationOnce(
      () => new Promise((resolve) => (land = resolve)),
    )
    refreshStack.mockResolvedValue(undefined)
    await renderWithStack(refreshStack)
    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-02T00:00:00',
    } as never)
    await tick()
    await tick()
    expect(refreshStack).toHaveBeenCalledTimes(1)

    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-03T00:00:00',
    } as never)
    await act(async () => land())
    await tick()
    expect(refreshStack).toHaveBeenCalledTimes(2)
  })

  it('a tick waits for the items when the stack read failed first', async () => {
    const refreshStack = vi.fn<() => Promise<void>>()
    refreshStack.mockRejectedValueOnce(new Error('Network'))
    refreshStack.mockResolvedValue(undefined)
    await renderWithStack(refreshStack)
    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-02T00:00:00',
    } as never)
    let land: () => void = () => {}
    vi.mocked(api.getListItems).mockClear()
    vi.mocked(api.getListItems).mockImplementationOnce(
      () => new Promise((resolve) => (land = () => resolve([] as never))),
    )
    await tick()
    await tick()
    expect(api.getListItems).toHaveBeenCalledTimes(1)

    await act(async () => land())
    await tick()
    expect(api.getListItems).toHaveBeenCalledTimes(2)
  })

  it('a tick waits for the items when the stores read failed first', async () => {
    await renderWithStack(vi.fn(async () => {}))
    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-02T00:00:00',
    } as never)
    vi.mocked(api.getListStores).mockRejectedValueOnce(new Error('Network'))
    vi.mocked(api.getListItems).mockClear()
    vi.mocked(api.getListItems).mockImplementationOnce(
      () => new Promise(() => {}),
    )
    await tick()
    await tick()
    expect(api.getListItems).toHaveBeenCalledTimes(1)
  })

  it('a tick still waits for a slow poll after a forced refresh lands', async () => {
    const refreshStack = vi.fn<() => Promise<void>>()
    refreshStack.mockImplementationOnce(() => new Promise(() => {}))
    refreshStack.mockResolvedValue(undefined)
    const { result } = await renderWithStack(refreshStack)
    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-02T00:00:00',
    } as never)
    await tick()
    await act(async () => result.current.refresh())
    expect(refreshStack).toHaveBeenCalledTimes(2)

    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-03T00:00:00',
    } as never)
    await tick()
    expect(refreshStack).toHaveBeenCalledTimes(2)
  })

  it('a refresh that never answers does not stop the poll for good', async () => {
    const refreshStack = vi.fn<() => Promise<void>>()
    refreshStack.mockImplementationOnce(() => new Promise(() => {}))
    refreshStack.mockResolvedValue(undefined)
    await renderWithStack(refreshStack)
    vi.mocked(api.getListUpdatedAt).mockResolvedValue({
      updated_at: '2026-01-02T00:00:00',
    } as never)
    for (let i = 0; i < 8; i++) await tick()
    expect(refreshStack).toHaveBeenCalledTimes(2)
  })

  it('reads the stack on the next poll when its first read failed', async () => {
    let failed = true
    const refresh = vi.fn(async () => {
      failed = false
    })
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast, undefined, {
        refresh,
        needsRefresh: () => failed,
      }),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    await tick()
    await tick()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('the poll reads nothing behind the error screen', async () => {
    vi.mocked(api.getListItems).mockRejectedValue(new Error('Network'))
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('error'))
    vi.mocked(api.getListItems).mockClear()
    await tick()
    expect(api.getListItems).not.toHaveBeenCalled()
  })

  it('never goes back to loading on a refresh, even with no local cache', async () => {
    const { result, statuses } = await renderWithStack(vi.fn(async () => {}))
    localStorage.removeItem('cqs_list_cache_list-1')
    statuses.length = 0
    vi.mocked(api.getListItems).mockResolvedValue([
      { ...item1, name: 'Leche entera' },
    ] as never)

    await act(() => result.current.refresh())

    expect(result.current.items[0].name).toBe('Leche entera')
    expect(new Set(statuses)).toEqual(new Set(['success']))
  })

  it('retry reads the list and the stack again after a failed open', async () => {
    vi.mocked(api.getListItems).mockRejectedValueOnce(new Error('Network'))
    const refreshStack = vi.fn(async () => {})
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast, undefined, {
        refresh: refreshStack,
        needsRefresh: () => false,
      }),
    )
    await waitFor(() => expect(result.current.status).toBe('error'))
    act(() => result.current.retry())
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(refreshStack).toHaveBeenCalledTimes(1)
  })

  it('a refresh of the last list that lands late never shows in the next one', async () => {
    const { result, rerender } = renderHook(
      ({ id }) => useListItems(id, mockGetToken, mockShowToast),
      { initialProps: { id: 'list-1' } },
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    let landOld: (items: ListItem[]) => void = () => {}
    vi.mocked(api.getListItems).mockImplementationOnce(
      () => new Promise((resolve) => (landOld = resolve)) as never,
    )
    let old: Promise<void> = Promise.resolve()
    await act(async () => {
      old = result.current.refresh()
    })
    const other = { ...item1, id: 'item-9', list_id: 'list-9' }
    vi.mocked(api.getListItems).mockResolvedValue([other] as never)
    rerender({ id: 'list-9' })
    await waitFor(() => expect(result.current.items).toEqual([other]))
    await act(async () => {
      landOld([item1])
      await old
    })
    expect(result.current.items).toEqual([other])
    localStorage.removeItem('cqs_list_cache_list-9')
  })

  it('an older read that lands last does not undo a newer one', async () => {
    const { result } = await renderWithStack(vi.fn(async () => {}))
    let landOld: (items: ListItem[]) => void = () => {}
    vi.mocked(api.getListItems).mockImplementationOnce(
      () => new Promise((resolve) => (landOld = resolve)) as never,
    )
    let old: Promise<void> = Promise.resolve()
    await act(async () => {
      old = result.current.refresh()
    })
    vi.mocked(api.getListItems).mockResolvedValue([
      { ...item1, name: 'Nueva' },
    ] as never)
    await act(() => result.current.refresh())
    await act(async () => {
      landOld([item1])
      await old
    })
    expect(result.current.items[0].name).toBe('Nueva')
  })
})

describe('useListItems — rebuyItem', () => {
  const bought: ListItem = {
    ...item1,
    id: 'bought-1',
    name: 'Pan',
    purchased: true,
    purchased_at: '2026-01-01T00:00:00Z',
  }
  const line: ListItem = { ...item1, id: 'line-1', name: 'Pan' }

  beforeEach(() => {
    reportRequestOutcome(true)
    vi.mocked(api.getListItems).mockResolvedValue([item1, bought] as never)
  })

  afterEach(() => {
    reportRequestOutcome(true)
  })

  const renderReady = async (refreshStack = vi.fn(async () => {})) => {
    const onListSuspect = vi.fn()
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast, onListSuspect, {
        refresh: refreshStack,
        needsRefresh: () => false,
      }),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    return { result, refreshStack, onListSuspect }
  }

  it('inserts the new line with the pending ones and leaves the stack alone', async () => {
    vi.mocked(api.rebuyPurchaseItem).mockResolvedValue(line)
    const { result, refreshStack } = await renderReady()
    await act(() => result.current.rebuyItem('p1', 'bought-1'))
    expect(result.current.items.map((i) => i.id)).toEqual([
      'item-1',
      'line-1',
      'bought-1',
    ])
    expect(refreshStack).not.toHaveBeenCalled()
  })

  it('updates the pending line the server already had', async () => {
    vi.mocked(api.rebuyPurchaseItem).mockResolvedValue({
      ...item1,
      quantity: '3',
    })
    const { result } = await renderReady()
    await act(() => result.current.rebuyItem('p1', 'bought-1'))
    expect(result.current.items.map((i) => i.id)).toEqual([
      'item-1',
      'bought-1',
    ])
    expect(result.current.items[0].quantity).toBe('3')
  })

  it('keeps the line when a read from before the re-buy lands after it', async () => {
    vi.mocked(api.rebuyPurchaseItem).mockResolvedValue(line)
    const { result } = await renderReady()
    let landRead: (items: ListItem[]) => void = () => {}
    vi.mocked(api.getListItems).mockImplementationOnce(
      () => new Promise((resolve) => (landRead = resolve)) as never,
    )
    let read: Promise<void> = Promise.resolve()
    await act(async () => {
      read = result.current.refresh()
    })
    await act(() => result.current.rebuyItem('p1', 'bought-1'))
    await act(async () => {
      landRead([item1, bought])
      await read
    })
    expect(result.current.items.map((i) => i.id)).toContain('line-1')
  })

  it('refuses offline with a toast and sends nothing', async () => {
    const { result } = await renderReady()
    act(() => reportRequestOutcome(false))
    await act(() => result.current.rebuyItem('p1', 'bought-1'))
    expect(api.rebuyPurchaseItem).not.toHaveBeenCalled()
    expect(mockShowToast).toHaveBeenCalledWith('Sin conexión')
  })

  it('says so and reports a 404 answer', async () => {
    const gone = new ApiError(404, 'gone')
    gone.status = 404
    vi.mocked(api.rebuyPurchaseItem).mockRejectedValue(gone)
    const { result, onListSuspect } = await renderReady()
    await act(() => result.current.rebuyItem('p1', 'bought-1'))
    expect(mockShowToast).toHaveBeenCalledWith('No se pudo volver a comprar')
    expect(onListSuspect).toHaveBeenCalled()
  })
})
