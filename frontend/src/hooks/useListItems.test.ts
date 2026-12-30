import { act, renderHook, waitFor } from '@testing-library/react'
import 'fake-indexeddb/auto'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import * as api from '../lib/api'
import { ApiError } from '../lib/api'
import { loadCategories } from '../lib/categories'
import { reportRequestOutcome } from '../lib/connectivity'
import { applyChanges } from '../lib/listCopy'
import { clearListCopies, listCopyWriter, loadListCopy } from '../lib/listStore'
import type { ListChanges, ListItem, ListStoreEntry } from '../types'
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

const fakeClock = () =>
  vi.useFakeTimers({
    shouldAdvanceTime: true,
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'Date',
    ],
  })

const waitForStorage = async () => {
  for (let i = 0; i < 3; i++) await loadListCopy('none')
}

const nextPoll = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(5000)
    await waitForStorage()
  })

let server: { cursor: number; items: ListItem[]; stores: ListStoreEntry[] }

function wholeList(items: ListItem[], cursor: string | null): ListChanges {
  return {
    cursor,
    full: true,
    header: { id: 'list-1', name: 'Compra', emoji: null, owner_id: 'user-1' },
    items,
    purchases: [],
    stores: server.stores,
    members: mockRawMembers,
    deleted: { items: [], purchases: [], members: [] },
  }
}

function nothingNew(cursor: string | null): ListChanges {
  return {
    ...wholeList([], cursor),
    full: false,
    header: null,
    stores: [],
    members: [],
  }
}

function serve(change: Partial<Omit<typeof server, 'cursor'>> = {}) {
  server = { ...server, ...change, cursor: server.cursor + 1 }
  vi.mocked(api.getListChanges).mockImplementation(
    async (_token, _list, since) =>
      since === `c${server.cursor}`
        ? nothingNew(since)
        : wholeList(server.items, `c${server.cursor}`),
  )
}

function holdNextRead() {
  let resolve!: (answer: ListChanges) => void
  vi.mocked(api.getListChanges).mockImplementationOnce(
    () => new Promise((r) => (resolve = r)),
  )
  return (items: ListItem[]) => {
    server = { ...server, cursor: server.cursor + 1 }
    resolve(wholeList(items, `c${server.cursor}`))
  }
}

async function seedCopy(listId = 'list-1', items = [item1], cursor = 'old') {
  const answer = wholeList(items, cursor)
  await listCopyWriter(listId)(null, answer, applyChanges(null, answer))
}

async function storedItems(listId = 'list-1') {
  const copy = await loadListCopy(listId)
  return copy && [...copy.items.values()]
}

beforeEach(async () => {
  vi.clearAllMocks()
  await clearListCopies()
  server = { cursor: 0, items: [], stores: [] }
  serve({ items: [item1] })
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
    vi.mocked(api.getListChanges).mockRejectedValue(new Error('Network'))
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
    serve({ items: [stale] })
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
    serve({ items: [backdated] })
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
    serve({ items: [backdated] })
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
    serve({ items: [{ ...item1, name: 'Pan integral' }] })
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
    serve({ items: [itemWithEan] })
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
    serve({ items: [purchasedItem] })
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
  beforeEach(() => fakeClock())
  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(document, 'visibilityState', {
      get: () => 'visible',
      configurable: true,
    })
  })

  it('paints what the poll brings, members included', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    await nextPoll()

    const updatedItem: ListItem = { ...item1, name: 'Leche Updated' }
    serve({ items: [updatedItem] })

    await nextPoll()

    expect(result.current.items[0].name).toBe('Leche Updated')
  })

  it('skips the poll tick when the tab is hidden', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))

    const callsBefore = vi.mocked(api.getListChanges).mock.calls.length

    Object.defineProperty(document, 'visibilityState', {
      get: () => 'hidden',
      configurable: true,
    })

    await nextPoll()

    expect(vi.mocked(api.getListChanges).mock.calls.length).toBe(callsBefore)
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
    await nextPoll()

    const updatedItem: ListItem = { ...item1, name: 'Leche Catch-Up' }
    serve({ items: [updatedItem] })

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

describe('useListItems — the stored copy', () => {
  it('paints the copy, then asks only for what changed since', async () => {
    await seedCopy('list-1', [item1, item2])
    let land!: (answer: ListChanges) => void
    vi.mocked(api.getListChanges).mockImplementationOnce(
      () => new Promise((r) => (land = r)),
    )
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current.items.map((i) => i.name)).toEqual(['Leche', 'Pan'])
    expect(result.current.members.get('user-1')?.displayName).toBe('Alice')
    expect(api.getListChanges).toHaveBeenCalledWith(
      mockGetToken,
      'list-1',
      'old',
    )

    await act(async () =>
      land({
        ...nothingNew('new'),
        items: [{ ...item1, name: 'Leche entera' }],
        deleted: { items: ['item-2'] },
      }),
    )

    expect(result.current.items.map((i) => i.name)).toEqual(['Leche entera'])
    await waitFor(async () =>
      expect(await loadListCopy('list-1')).toMatchObject({ cursor: 'new' }),
    )
    expect((await storedItems())?.map((i) => i.name)).toEqual(['Leche entera'])
  })

  it('with no copy, downloads the whole list and stores it', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(api.getListChanges).toHaveBeenCalledWith(
      mockGetToken,
      'list-1',
      null,
    )
    await waitFor(async () => expect(await storedItems()).toEqual([item1]))
  })

  it('keeps the copy on screen when the network fails', async () => {
    await seedCopy()
    vi.mocked(api.getListChanges).mockRejectedValue(
      new TypeError('Failed to fetch'),
    )
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(api.getListChanges).toHaveBeenCalled())
    await act(async () => {
      await Promise.resolve()
    })
    expect(result.current.status).toBe('success')
    expect(result.current.items).toEqual([item1])
  })

  it('works the same when IndexedDB fails', async () => {
    const spy = vi
      .spyOn(IDBDatabase.prototype, 'transaction')
      .mockImplementation(() => {
        throw new Error('no storage')
      })
    try {
      const { result } = renderHook(() =>
        useListItems('list-1', mockGetToken, mockShowToast),
      )
      await waitFor(() => expect(result.current.items).toEqual([item1]))
      await act(() => result.current.refresh())
      expect(api.getListChanges).toHaveBeenLastCalledWith(
        mockGetToken,
        'list-1',
        `c${server.cursor}`,
      )
    } finally {
      spy.mockRestore()
    }
  })

  it('stores the server answer to a write, never the optimistic line', async () => {
    let ackUpdate!: (saved: ListItem) => void
    vi.mocked(api.updateItem).mockReturnValue(
      new Promise((r) => (ackUpdate = r)),
    )
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(async () => expect(await storedItems()).toEqual([item1]))

    let toggle!: Promise<void>
    act(() => {
      toggle = result.current.togglePurchased('item-1')
    })
    expect(result.current.items[0].purchased).toBe(true)
    expect(await storedItems()).toEqual([item1])

    const saved = { ...item1, purchased: true, purchase_id: 'trip-1' }
    await act(async () => {
      ackUpdate(saved)
      await toggle
    })
    await waitFor(async () => expect(await storedItems()).toEqual([saved]))
  })

  it('stores what an add, a correction and a re-buy answer, and drops a deleted line', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(async () => expect(await storedItems()).toEqual([item1]))

    vi.mocked(api.createItem).mockResolvedValue(item2)
    await act(async () => {
      await result.current.addItem({
        name: 'Pan',
        quantity: null,
        brand: null,
        stores: [],
      })
    })
    await waitFor(async () =>
      expect(await storedItems()).toEqual([item1, item2]),
    )

    const corrected = { ...item2, quantity: '3' }
    vi.mocked(api.updateItem).mockResolvedValue(corrected)
    await act(async () => {
      await result.current.correctItem('item-2', { quantity: '3' })
    })
    await waitFor(async () =>
      expect(await storedItems()).toEqual([item1, corrected]),
    )

    const bought = { ...item1, id: 'item-3' }
    vi.mocked(api.rebuyPurchaseItem).mockResolvedValue(bought)
    await act(() => result.current.rebuyItem('p1', 'x'))
    await waitFor(async () =>
      expect(await storedItems()).toEqual([item1, corrected, bought]),
    )

    vi.mocked(api.deleteItem).mockResolvedValue(null)
    await act(() => result.current.removeItem('item-1'))
    await waitFor(async () =>
      expect(await storedItems()).toEqual([corrected, bought]),
    )
  })

  it('asks again from the old cursor when a write raced the read', async () => {
    await seedCopy()
    const landRead = holdNextRead()
    const saved = { ...item1, purchased: true }
    vi.mocked(api.updateItem).mockResolvedValue(saved)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toHaveLength(1))
    await waitFor(() => expect(api.getListChanges).toHaveBeenCalled())
    await act(() => result.current.togglePurchased('item-1'))
    await act(async () => landRead([{ ...item1, name: 'Vieja' }]))

    expect(result.current.items).toMatchObject([
      { name: 'Leche', purchased: true },
    ])
    await waitFor(async () => expect(await storedItems()).toEqual([saved]))
    expect(await loadListCopy('list-1')).toMatchObject({ cursor: 'old' })

    const fresh = { ...saved, name: 'Leche entera' }
    serve({ items: [fresh] })
    await act(() => result.current.refresh())
    expect(api.getListChanges).toHaveBeenLastCalledWith(
      mockGetToken,
      'list-1',
      'old',
    )
    expect(result.current.items).toEqual([fresh])
  })

  it('keeps a write still on its way when a read that started after it lands', async () => {
    let ackUpdate!: (saved: ListItem) => void
    vi.mocked(api.updateItem).mockReturnValue(
      new Promise((r) => (ackUpdate = r)),
    )
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toHaveLength(1))
    let toggle!: Promise<void>
    act(() => {
      toggle = result.current.togglePurchased('item-1')
    })
    serve({ items: [item1, item2] })
    await act(() => result.current.refresh())
    expect(result.current.items).toHaveLength(2)
    expect(result.current.items[0].purchased).toBe(true)
    await act(async () => {
      ackUpdate({ ...item1, purchased: true })
      await toggle
    })
  })

  it('heals a line whose write answered later than a newer change', async () => {
    let ackUpdate!: (saved: ListItem) => void
    vi.mocked(api.updateItem).mockReturnValue(
      new Promise((r) => (ackUpdate = r)),
    )
    const newer = { ...item1, brand: 'Pascual', quantity: '9' }
    serve({ items: [newer] })
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toEqual([newer]))
    let correction!: Promise<unknown>
    act(() => {
      correction = result.current.correctItem('item-1', { quantity: '2' })
    })
    await act(async () => {
      ackUpdate({ ...item1, quantity: '2' })
      await correction
    })
    expect(result.current.items[0].quantity).toBe('2')

    await act(() => result.current.refresh())
    expect(result.current.items).toEqual([newer])
  })

  it('takes the copy another tab left, and asks from its cursor', async () => {
    const refreshStack = vi.fn(async () => {})
    fakeClock()
    onTestFinished(() => void vi.useRealTimers())
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast, undefined, {
        refresh: refreshStack,
        needsRefresh: () => false,
      }),
    )
    await waitFor(async () => expect(await storedItems()).toEqual([item1]))
    const mine = `c${server.cursor}`
    const theirs = wholeList([item1, item2], 'from-other-tab')
    await listCopyWriter('list-1')(mine, theirs, applyChanges(null, theirs))

    vi.mocked(api.getListChanges).mockResolvedValueOnce(
      wholeList([item1], mine),
    )
    await nextPoll()
    expect(result.current.items).toEqual([item1])
    expect(refreshStack).toHaveBeenCalledTimes(1)
    expect(await loadListCopy('list-1')).toMatchObject({
      cursor: 'from-other-tab',
    })

    vi.mocked(api.getListChanges).mockImplementation(
      async (_token, _list, since) => nothingNew(since),
    )
    await nextPoll()
    expect(api.getListChanges).toHaveBeenLastCalledWith(
      mockGetToken,
      'list-1',
      'from-other-tab',
    )
    expect(result.current.items).toEqual([item1, item2])
    await nextPoll()
    expect(refreshStack).toHaveBeenCalledTimes(1)
  })

  it('moves the cursor on again once every write has settled', async () => {
    vi.mocked(api.updateItem).mockResolvedValue(item1)
    vi.mocked(api.createItem).mockResolvedValue(item2)
    vi.mocked(api.rebuyPurchaseItem).mockResolvedValue(item2)
    vi.mocked(api.deleteItem).mockResolvedValue(null)
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toEqual([item1]))
    const pan = { name: 'Pan', quantity: null, brand: null, stores: [] }
    const writeAll = async () => {
      await result.current.togglePurchased('item-1')
      await result.current.correctItem('item-1', { quantity: '1' })
      await result.current.addItem(pan)
      await result.current.rebuyItem('p1', 'x')
      await result.current.removeItem('item-2')
    }
    await act(writeAll)
    for (const write of [
      api.updateItem,
      api.createItem,
      api.rebuyPurchaseItem,
      api.deleteItem,
    ]) {
      vi.mocked(write).mockRejectedValue(new Error('Network'))
    }
    await act(writeAll)

    serve()
    await act(() => result.current.refresh())
    await act(() => result.current.refresh())
    expect(api.getListChanges).toHaveBeenLastCalledWith(
      mockGetToken,
      'list-1',
      `c${server.cursor}`,
    )
    expect(result.current.items).toEqual([item1])
  })

  it('a poll with nothing new repaints nothing', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(async () => expect(await storedItems()).toEqual([item1]))
    const painted = result.current.items
    await act(() => result.current.refresh())
    expect(result.current.items).toBe(painted)
  })

  it('a rename this tab painted gives way to what the server says', async () => {
    const lidl = { store_key: 'lidl', display_name: 'Lidl' }
    serve({ stores: [lidl] })
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.storeEntries).toEqual([lidl]))
    await waitFor(async () => expect(await storedItems()).toEqual([item1]))
    act(() => result.current.applyStoreRename('lidl', 'LIDL'))
    await act(() => result.current.refresh())
    expect(result.current.storeEntries).toEqual([lidl])
  })

  it('never paints the last list in the next one, copy or read', async () => {
    await seedCopy()
    const { result, rerender } = renderHook(
      ({ id }) => useListItems(id, mockGetToken, mockShowToast),
      { initialProps: { id: 'list-1' } },
    )
    const landOld = holdNextRead()
    rerender({ id: 'list-9' })
    await waitFor(() => expect(api.getListChanges).toHaveBeenCalled())
    await act(waitForStorage)
    expect(result.current.items).toEqual([])
    rerender({ id: 'list-1' })
    holdNextRead()
    await act(async () => {
      landOld([{ ...item1, id: 'item-9', list_id: 'list-9' }])
      await waitForStorage()
    })
    expect(result.current.items).toEqual([item1])
    expect(await loadListCopy('list-9')).toBeNull()
  })

  it('does not store a read that ends after the cleanup', async () => {
    const landRead = holdNextRead()
    renderHook(() => useListItems('list-1', mockGetToken, mockShowToast))
    await waitFor(() => expect(api.getListChanges).toHaveBeenCalled())
    await clearListCopies()
    await act(async () => {
      landRead([item1])
    })
    await act(async () => {
      await waitForStorage()
    })
    expect(await loadListCopy('list-1')).toBeNull()
  })
})

describe('useListItems — store registry', () => {
  it('resolves any spelling variant to the canonical display name', async () => {
    serve({ stores: [{ store_key: 'ahorramas', display_name: 'Ahorramas' }] })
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
    serve({ stores: [{ store_key: 'ahorramas', display_name: 'Ahorra Más' }] })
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

  it('shows a member and a store that the poll brings', async () => {
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('success'))
    vi.mocked(api.getListChanges).mockResolvedValue({
      ...nothingNew('next'),
      stores: [{ store_key: 'lidl', display_name: 'Lidl' }],
      members: [
        { ...mockRawMembers[0], id: 'm2', user_id: 'user-2', display_name: '' },
      ],
    })
    await act(() => result.current.refresh())
    expect(result.current.displayStore('LIDL')).toBe('Lidl')
    expect([...result.current.members.keys()]).toEqual(['user-1', 'user-2'])
    expect(result.current.members.get('user-2')?.initial).toBe('?')
  })
})

describe('useListItems — errors roll back the optimistic write', () => {
  it('addItem: removes temp item on network error', async () => {
    serve({ items: [item1] })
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
    serve({ items: [item1] })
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
    serve({ items: [item1] })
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
    serve({ items: [item1] })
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

  async function openWithReadInFlight() {
    await seedCopy()
    const landRead = holdNextRead()
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.items).toHaveLength(1))
    await waitFor(() => expect(api.getListChanges).toHaveBeenCalled())
    return { result, landRead: () => landRead([item1, item2]) }
  }

  it('keeps a purchase made while the initial read was in flight', async () => {
    const { result, landRead } = await openWithReadInFlight()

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
    const { result, landRead } = await openWithReadInFlight()
    vi.mocked(api.createItem).mockResolvedValue({
      ...item1,
      id: 'item-3',
      name: 'Huevos',
    } as never)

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
    const { result, landRead } = await openWithReadInFlight()

    await act(async () => {
      await result.current.removeItem('item-1')
    })
    expect(result.current.items).toHaveLength(0)

    act(() => landRead())
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    expect(result.current.items[0].id).toBe('item-2')
  })

  it('keeps a price saved while the initial read was in flight', async () => {
    const { result, landRead } = await openWithReadInFlight()
    vi.mocked(api.updateItem).mockImplementation(
      async (_token, _list, _id, patch) =>
        ({ ...result.current.items[0], ...patch }) as ListItem,
    )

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

  it('does not carry a written item into the list opened next', async () => {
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

    const landRead = holdNextRead()
    rerender({ id: 'list-2' })
    await waitFor(() => expect(api.getListChanges).toHaveBeenCalledTimes(2))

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
  })

  it('reads again when a write raced the read, to pick up what it dropped', async () => {
    fakeClock()
    try {
      await seedCopy()
      const landRead = holdNextRead()

      const { result } = renderHook(() =>
        useListItems('list-1', mockGetToken, mockShowToast),
      )
      await waitFor(() => expect(result.current.items).toHaveLength(1))
      await waitFor(() => expect(api.getListChanges).toHaveBeenCalled())

      await act(async () => {
        await result.current.togglePurchased('item-1')
      })

      await act(async () => landRead([{ ...item1, name: 'Leche entera' }]))
      await waitFor(() => expect(result.current.items[0].purchased).toBe(true))
      expect(result.current.items[0].name).toBe('Leche')

      serve({ items: [{ ...item1, name: 'Leche entera', purchased: true }] })
      await nextPoll()

      await waitFor(() =>
        expect(result.current.items[0].name).toBe('Leche entera'),
      )
      expect(result.current.items[0].purchased).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps asking for the re-read when the poll that owed it failed', async () => {
    fakeClock()
    try {
      await seedCopy()
      const landRead = holdNextRead()

      const { result } = renderHook(() =>
        useListItems('list-1', mockGetToken, mockShowToast),
      )
      await waitFor(() => expect(result.current.items).toHaveLength(1))
      await waitFor(() => expect(api.getListChanges).toHaveBeenCalled())

      await act(async () => {
        await result.current.togglePurchased('item-1')
      })
      await act(async () => landRead([{ ...item1, name: 'Leche entera' }]))
      await waitFor(() => expect(result.current.items[0].purchased).toBe(true))

      vi.mocked(api.getListChanges).mockRejectedValue(new Error('Network'))
      await nextPoll()
      expect(result.current.items[0].name).toBe('Leche')

      serve({ items: [{ ...item1, name: 'Leche entera', purchased: true }] })
      await nextPoll()

      await waitFor(() =>
        expect(result.current.items[0].name).toBe('Leche entera'),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads again when a write settled inside the poll read', async () => {
    fakeClock()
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

      const landPoll = holdNextRead()

      await nextPoll()
      await waitFor(() => expect(api.getListChanges).toHaveBeenCalledTimes(2))

      await act(async () => {
        ackUpdate()
        await toggle
      })
      await act(async () =>
        landPoll([{ ...item1, name: 'Leche entera', purchased: true }]),
      )
      await waitFor(() => expect(result.current.items[0].purchased).toBe(true))
      expect(result.current.items[0].name).toBe('Leche')

      serve({ items: [{ ...item1, name: 'Leche entera', purchased: true }] })
      await nextPoll()

      await waitFor(() =>
        expect(result.current.items[0].name).toBe('Leche entera'),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('a read no write raced asks no second read', async () => {
    fakeClock()
    try {
      const { result } = renderHook(() =>
        useListItems('list-1', mockGetToken, mockShowToast),
      )
      await waitFor(() => expect(result.current.status).toBe('success'))

      await nextPoll()

      expect(api.getListChanges).toHaveBeenCalledTimes(2)
      expect(api.getListChanges).toHaveBeenLastCalledWith(
        mockGetToken,
        'list-1',
        `c${server.cursor}`,
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not duplicate an added item the read already carried', async () => {
    const { result, landRead } = await openWithReadInFlight()
    let ackCreate!: (created: ListItem) => void
    vi.mocked(api.createItem).mockReturnValue(
      new Promise<ListItem>((r) => {
        ackCreate = r
      }) as never,
    )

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
    const { result, landRead } = await openWithReadInFlight()

    act(() => landRead())
    await waitFor(() => expect(result.current.items).toHaveLength(2))

    expect(result.current.items.find((i) => i.id === 'item-1')?.purchased).toBe(
      false,
    )
  })
})

describe('useListItems — a poll that lands after a write settles', () => {
  beforeEach(() => fakeClock())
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

    const landPoll = holdNextRead()

    await nextPoll()
    await waitFor(() => expect(api.getListChanges).toHaveBeenCalledTimes(2))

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
    serve({ items: [item1] })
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
    serve({
      items: [
        {
          ...item1,
          price: 8.82,
          price_per: 'KILOGRAM',
          price_before: 12.6,
          price_store: 'Lidl',
        },
      ],
    })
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

  it.each([403, 404])('reports a %i when the list opens', async (status) => {
    vi.mocked(api.getListChanges).mockRejectedValue(apiError(status))
    const { result } = renderWithSuspect()
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(onListSuspect).toHaveBeenCalledTimes(1)
  })

  it('a failed delete puts the line back, says so and reports a 404', async () => {
    vi.mocked(api.deleteItem).mockRejectedValue(apiError(404))
    const { result } = renderWithSuspect()
    await waitFor(() => expect(result.current.status).toBe('success'))
    await act(() => result.current.removeItem('item-1'))
    expect(result.current.items).toEqual([item1])
    expect(mockShowToast).toHaveBeenCalledWith(
      'No se pudo eliminar el producto',
    )
    expect(onListSuspect).toHaveBeenCalledTimes(1)
  })

  it('reports a typed 404 from the poll, not a poll blip', async () => {
    fakeClock()
    const { result } = renderWithSuspect()
    await waitFor(() => expect(result.current.status).toBe('success'))

    vi.mocked(api.getListChanges).mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    )
    await nextPoll()
    expect(onListSuspect).not.toHaveBeenCalled()

    vi.mocked(api.getListChanges).mockRejectedValueOnce(apiError(404))
    await nextPoll()
    expect(onListSuspect).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
})

describe('useListItems — correctItem', () => {
  const SIX = { count: 6, content: 1, unit: 'l' as const }

  beforeEach(() => {
    reportRequestOutcome(true)
    serve({ items: [item1] })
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
    serve({
      items: [
        {
          ...item1,
          category: { id: 'en:milks', name: 'Leches' },
          category_source: 'ai',
        },
      ],
    })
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
    serve({
      items: [
        {
          ...item1,
          category: { id: 'en:milks', name: 'Leches' },
          category_source: 'ai',
        },
      ],
    })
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
    fakeClock()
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

  it('refreshes the stack when the poll sees a change, and only then', async () => {
    const refreshStack = vi.fn(async () => {})
    await renderWithStack(refreshStack)
    await nextPoll()
    expect(refreshStack).not.toHaveBeenCalled()

    serve()
    await nextPoll()
    expect(refreshStack).toHaveBeenCalledTimes(1)
    await nextPoll()
    expect(refreshStack).toHaveBeenCalledTimes(1)
  })

  it('a refresh reads the stack even when the list did not change', async () => {
    const refreshStack = vi.fn(async () => {})
    const { result } = await renderWithStack(refreshStack)
    await act(() => result.current.refresh())
    expect(refreshStack).toHaveBeenCalledTimes(1)
  })

  it('tries again on the next poll when the stack read failed', async () => {
    const refreshStack = vi.fn<() => Promise<void>>()
    refreshStack.mockRejectedValueOnce(new Error('Network'))
    refreshStack.mockResolvedValue(undefined)
    await renderWithStack(refreshStack)
    serve()
    await nextPoll()
    await nextPoll()
    await nextPoll()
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
    serve()
    await nextPoll()
    await nextPoll()
    expect(refreshStack).toHaveBeenCalledTimes(1)

    serve()
    await act(async () => land())
    await nextPoll()
    expect(refreshStack).toHaveBeenCalledTimes(2)
  })

  it('a tick waits for a slow read of the changes', async () => {
    await renderWithStack(vi.fn(async () => {}))
    const landRead = holdNextRead()
    vi.mocked(api.getListChanges).mockClear()
    await nextPoll()
    await nextPoll()
    expect(api.getListChanges).toHaveBeenCalledTimes(1)

    await act(async () => {
      landRead([])
      await waitForStorage()
    })
    await nextPoll()
    expect(api.getListChanges).toHaveBeenCalledTimes(2)
  })

  it('a tick still waits for a slow poll after a forced refresh lands', async () => {
    const refreshStack = vi.fn<() => Promise<void>>()
    refreshStack.mockImplementationOnce(() => new Promise(() => {}))
    refreshStack.mockResolvedValue(undefined)
    const { result } = await renderWithStack(refreshStack)
    serve()
    await nextPoll()
    await act(async () => result.current.refresh())
    expect(refreshStack).toHaveBeenCalledTimes(2)

    serve()
    await nextPoll()
    expect(refreshStack).toHaveBeenCalledTimes(2)
  })

  it('a refresh that never answers does not stop the poll for good', async () => {
    const refreshStack = vi.fn<() => Promise<void>>()
    refreshStack.mockImplementationOnce(() => new Promise(() => {}))
    refreshStack.mockResolvedValue(undefined)
    await renderWithStack(refreshStack)
    serve()
    for (let i = 0; i < 8; i++) await nextPoll()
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
    await nextPoll()
    await nextPoll()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('the poll opens the list by itself once the server answers', async () => {
    vi.mocked(api.getListChanges).mockRejectedValue(new Error('Network'))
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(result.current.status).toBe('error'))
    await nextPoll()
    expect(result.current.status).toBe('error')
    serve()
    await nextPoll()
    expect(result.current.status).toBe('success')
    expect(result.current.items).toEqual([item1])
  })

  it('a first read that fails late does not hide what a refresh brought', async () => {
    let failFirst!: (err: Error) => void
    vi.mocked(api.getListChanges).mockImplementationOnce(
      () => new Promise((_, reject) => (failFirst = reject)),
    )
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast),
    )
    await waitFor(() => expect(api.getListChanges).toHaveBeenCalled())
    await act(() => result.current.refresh())
    expect(result.current.status).toBe('success')
    await act(async () => failFirst(new Error('Network')))
    expect(result.current.status).toBe('success')
    expect(result.current.items).toEqual([item1])
  })

  it('opens and polls when the database never answers', async () => {
    fakeClock()
    const get = vi
      .spyOn(IDBObjectStore.prototype, 'get')
      .mockImplementation(() => ({}) as IDBRequest)
    onTestFinished(() => {
      get.mockRestore()
      vi.useRealTimers()
    })
    const refreshStack = vi.fn(async () => {})
    const { result } = renderHook(() =>
      useListItems('list-1', mockGetToken, mockShowToast, undefined, {
        refresh: refreshStack,
        needsRefresh: () => false,
      }),
    )
    const wait = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms)
      })
    await wait(4000)
    expect(result.current.status).toBe('success')
    expect(result.current.items).toEqual([item1])

    serve({ items: [item1, item2] })
    await wait(10_000)
    expect(result.current.items).toEqual([item1, item2])
    const reads = refreshStack.mock.calls.length
    await wait(20_000)
    expect(refreshStack).toHaveBeenCalledTimes(reads)
  })

  it('never goes back to loading on a refresh, even with no local cache', async () => {
    const { result, statuses } = await renderWithStack(vi.fn(async () => {}))
    statuses.length = 0
    serve({ items: [{ ...item1, name: 'Leche entera' }] })

    await act(() => result.current.refresh())

    expect(result.current.items[0].name).toBe('Leche entera')
    expect(new Set(statuses)).toEqual(new Set(['success']))
  })

  it('retry reads the list and the stack again after a failed open', async () => {
    vi.mocked(api.getListChanges).mockRejectedValueOnce(new Error('Network'))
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
    const landOld = holdNextRead()
    let old: Promise<void> = Promise.resolve()
    await act(async () => {
      old = result.current.refresh()
    })
    const other = { ...item1, id: 'item-9', list_id: 'list-9' }
    serve({ items: [other] })
    rerender({ id: 'list-9' })
    await waitFor(() => expect(result.current.items).toEqual([other]))
    await act(async () => {
      landOld([item1])
      await old
    })
    expect(result.current.items).toEqual([other])
  })

  it('an older read that lands last does not undo a newer one', async () => {
    const { result } = await renderWithStack(vi.fn(async () => {}))
    const landOld = holdNextRead()
    let old: Promise<void> = Promise.resolve()
    await act(async () => {
      old = result.current.refresh()
    })
    serve({ items: [{ ...item1, name: 'Nueva' }] })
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
    serve({ items: [item1, bought] })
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
    const landRead = holdNextRead()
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
