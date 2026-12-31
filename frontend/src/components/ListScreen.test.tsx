import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as AuthContext from '../contexts/AuthContext'
import * as FeatureFlagsContextModule from '../contexts/FeatureFlagsContext'
import * as useListItemsModule from '../hooks/useListItems'
import * as api from '../lib/api'
import chainsSnapshot from '../lib/chains.generated.json'
import { reportRequestOutcome } from '../lib/connectivity'
import {
  isDismissed,
  _resetCacheForTesting as resetDismissals,
} from '../lib/dismissedSuggestions'
import { deleteListCopy } from '../lib/listStore'
import { countPdfPages } from '../lib/pdfPages'
import * as push from '../lib/push'
import { shrinkReceipt } from '../lib/receiptImage'
import { markSharingIntent } from '../lib/sharingIntent'
import type {
  BarcodeRead,
  ListItem,
  ListStoreEntry,
  NameMapping,
  NewPurchasedItem,
  PricePatch,
  PurchaseHeader,
  ReceiptScanResult,
} from '../types'
import { ListScreen } from './ListScreen'

vi.mock('@undecaf/barcode-detector-polyfill', () => ({
  BarcodeDetectorPolyfill: class {
    detect() {
      return Promise.resolve([])
    }
  },
}))

const { mockNewItem, mockScannedProduct } = vi.hoisted(() => ({
  mockNewItem: {
    name: 'Cacahuetes dulces',
    brand: 'Hacendado',
    ean: null,
    price: 3.15,
    price_per: null,
    store: 'Mercadona',
    quantity: '1',
    reduced: false,
  },
  mockScannedProduct: {
    ean: '8412345678901',
    name: 'Cacahuetes dulces',
    brand: 'Hacendado',
    stores: [],
    pack: null,
    list_pack: null,
  },
}))

vi.mock('../contexts/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('../contexts/FeatureFlagsContext', () => ({
  useFeatureFlags: vi.fn(),
}))
vi.mock('../hooks/useListItems')
vi.mock('../lib/firebase', () => ({
  getFirebaseAuth: vi.fn(() => ({ currentUser: null })),
  getMessagingIfSupported: vi.fn(() => Promise.resolve(null)),
}))
vi.mock('../lib/push', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/push')>()),
  canReceivePush: vi.fn(),
  enablePush: vi.fn(),
  permissionState: vi.fn(),
}))
vi.mock('../lib/api')
vi.mock('../lib/listStore')
vi.mock('../lib/receiptImage', () => ({
  shrinkReceipt: vi.fn(async (file: File) => file),
}))
vi.mock('../lib/pdfPages', () => ({ countPdfPages: vi.fn(async () => 3) }))
vi.mock('./ListMembersSheet', () => ({
  ListMembersSheet: ({
    onLeft,
    onListSuspect,
  }: {
    onLeft?: () => void
    onListSuspect?: () => void
  }) => (
    <div role="dialog" aria-label="Miembros">
      {onLeft && <button onClick={() => onLeft()}>Salir (mock)</button>}
      {onListSuspect && (
        <button onClick={() => onListSuspect()}>Sospechar (mock)</button>
      )}
    </div>
  ),
}))
vi.mock('./ReportSwitchRow', () => ({ ReportSwitchRow: () => null }))
vi.mock('./BarcodeScanner', () => ({
  BarcodeScanner: ({
    onResult,
    onNotFound,
  }: {
    onResult: (product: BarcodeRead) => void
    onNotFound: (ean: string) => void
  }) => (
    <div>
      <button onClick={() => onResult(mockScannedProduct)}>
        Escanear producto (mock)
      </button>
      <button onClick={() => onNotFound('8410188012374')}>
        Escanear desconocido (mock)
      </button>
    </div>
  ),
}))
vi.mock('./ReceiptScanSheet', () => ({
  default: ({
    result,
    store,
    onConfirm,
    onClose,
    onReReadReceipt,
  }: {
    result: ReceiptScanResult
    store: string | null
    onConfirm: (
      patches: PricePatch[],
      mappings: NameMapping[],
      newItems: NewPurchasedItem[],
      meta: { receiptDate: string | null; store: string | null },
    ) => Promise<boolean>
    onClose: () => void
    onReReadReceipt: () => void
  }) => {
    const meta = { receiptDate: result.receipt_date ?? null, store }
    return (
      <div>
        <button onClick={() => void onConfirm([], [], [], meta)}>
          Confirmar (mock)
        </button>
        <button onClick={() => void onConfirm([], [], [mockNewItem], meta)}>
          Confirmar con artículo nuevo (mock)
        </button>
        <button onClick={() => onReReadReceipt()}>Volver a leer (mock)</button>
        <button onClick={() => onClose()}>Cerrar (mock)</button>
      </div>
    )
  },
}))

const mockGetToken = vi.fn(async () => 'token')

const emptyHookResult = {
  status: 'success' as const,
  items: [] as ListItem[],
  purchases: [] as PurchaseHeader[],
  cursor: null as string | null,
  members: new Map(),
  storeEntries: [] as ListStoreEntry[],
  displayStore: (raw: string) => raw,
  applyStoreRename: vi.fn(),
  togglePurchased: vi.fn(),
  addItem: vi.fn(),
  correctItem: vi.fn(async (): Promise<ListItem | null> => null),
  removeItem: vi.fn(),
  rebuyItem: vi.fn(),
  retry: vi.fn(),
  refresh: vi.fn(async () => {}),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(api.markListSeen).mockResolvedValue(null)
  vi.mocked(api.getChains).mockResolvedValue(chainsSnapshot)
  vi.mocked(api.getCategories).mockResolvedValue([])
  vi.mocked(AuthContext.useAuth).mockReturnValue({
    user: {
      id: 'u1',
      displayName: 'Alice',
      photoUrl: null,
      email: 'alice@example.com',
      features: [],
      receiptConsent: null,
      classifyConsent: null,
    },
    getToken: mockGetToken,
    signIn: vi.fn(),
    signOut: vi.fn(),
    loading: false,
    isWaitlisted: false,
    recordReceiptConsent: vi.fn(),
    recordClassifyConsent: vi.fn(),
  })
  vi.mocked(FeatureFlagsContextModule.useFeatureFlags).mockReturnValue({
    isEnabled: () => true,
  })
  vi.mocked(useListItemsModule.useListItems).mockReturnValue(emptyHookResult)
  vi.mocked(api.getSuggestions).mockResolvedValue([])
  vi.mocked(api.getDueSuggestions).mockResolvedValue([])
  vi.mocked(api.getPurchaseItems).mockResolvedValue([])
  vi.mocked(api.getPriceHistory).mockResolvedValue({
    entries: [],
    category: null,
    store_order: [],
  })
})

afterEach(() => {
  vi.useRealTimers()
})

const TODAY = new Date().toISOString().slice(0, 19)
const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString().slice(0, 19)

function makeItem(overrides: Partial<ListItem>): ListItem {
  return {
    id: 'x',
    list_id: 'l1',
    name: 'Item',
    quantity: null,
    purchased_quantity: null,
    brand: null,
    stores: [],
    purchased: false,
    purchased_at: null,
    purchase_has_receipt: false,
    bought_by_weight: false,
    ean: null,
    price: null,
    price_per: null,
    price_store: null,
    added_by: 'u1',
    created_at: TODAY,
    updated_at: TODAY,
    ...overrides,
  }
}

const LECHE_TRIP: PurchaseHeader = {
  id: 'p1',
  list_id: 'list1',
  opened_at: '2026-07-21T09:00:00',
  tears_off_at: '2026-07-22T00:00:00',
  closed_at: '2026-07-21T20:00:00',
  store: 'Mercadona',
  total: 1,
  has_receipt: false,
  receipt: null,
}

const LECHE_BOUGHT = makeItem({
  id: 'b1',
  name: 'Leche',
  purchased: true,
  purchased_at: '2026-07-21T09:00:00',
  purchase_id: 'p1',
  purchase_ends_at: '2026-07-21T20:00:00',
  price: 1,
})

async function renameInFicha(from: string, to: string) {
  fireEvent.click(await screen.findByText(from))
  fireEvent.click(await screen.findByRole('button', { name: /^Nombre/ }))
  const input = screen.getByDisplayValue(from)
  fireEvent.change(input, { target: { value: to } })
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
}

describe('ListScreen', () => {
  it('refreshes the screen once a ficha edit on a bought line lands', async () => {
    const bought = LECHE_BOUGHT
    const correctItem = vi.fn(async () => bought)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [bought],
      purchases: [LECHE_TRIP],
      correctItem,
    })
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)

    await renameInFicha('Leche', 'Leche entera')

    expect(correctItem).toHaveBeenCalledWith('b1', { name: 'Leche entera' })
    await waitFor(() =>
      expect(emptyHookResult.refresh).toHaveBeenCalledTimes(1),
    )
  })

  it('refreshes the screen once a bought line is deleted after the undo window', async () => {
    const bought = LECHE_BOUGHT
    const removeItem = vi.fn(async () => {})
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [bought],
      purchases: [LECHE_TRIP],
      removeItem,
    })
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)

    const actionsBtn = await screen.findByRole('button', {
      name: 'Más opciones',
    })
    vi.useFakeTimers()
    try {
      fireEvent.click(actionsBtn)
      fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }))

      expect(
        screen.getByRole('button', { name: /deshacer eliminación de leche/i }),
      ).toBeInTheDocument()
      expect(removeItem).not.toHaveBeenCalled()

      await act(async () => {
        vi.advanceTimersByTime(3200)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(removeItem).toHaveBeenCalledWith('b1')
    await waitFor(() =>
      expect(emptyHookResult.refresh).toHaveBeenCalledTimes(1),
    )
  })

  it('replaces a deleted pending row with «Deshacer» and restores it on tap without calling removeItem', async () => {
    const pan = makeItem({ id: 'i1', name: 'Pan' })
    const removeItem = vi.fn(async () => {})
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [pan],
      removeItem,
    })
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)

    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
      expect(
        screen.queryByRole('button', { name: 'Volver a comprar' }),
      ).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }))

      const undoBtn = screen.getByRole('button', {
        name: /deshacer eliminación de pan/i,
      })
      expect(screen.getByText('Pan eliminado')).toHaveAttribute(
        'role',
        'status',
      )
      expect(undoBtn).toHaveFocus()
      fireEvent.click(undoBtn)

      act(() => {
        vi.advanceTimersByTime(5000)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(removeItem).not.toHaveBeenCalled()
    expect(screen.getByText('Pan')).toBeInTheDocument()
  })

  it('re-buys a stack ticket line through the action sheet via rebuyItem', async () => {
    const bought = LECHE_BOUGHT
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [bought],
      purchases: [LECHE_TRIP],
    })
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)

    const actionsBtn = await screen.findByRole('button', {
      name: 'Más opciones',
    })
    fireEvent.click(actionsBtn)
    const dialog = screen.getByRole('dialog', { name: 'Leche' })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Volver a comprar' }),
    )

    await waitFor(() =>
      expect(emptyHookResult.rebuyItem).toHaveBeenCalledWith('p1', 'b1'),
    )
  })

  it('offers «Volver a comprar» in the action sheet for an in-cart item and clones it', async () => {
    const cartItem = makeItem({
      id: 'c1',
      name: 'Huevos',
      brand: 'Camperos',
      quantity: '12',
      purchased: true,
      purchased_at: new Date().toISOString(),
      purchase_ends_at: new Date(Date.now() + 3600_000).toISOString(),
    })
    const addItem = vi.fn(async () => cartItem)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [cartItem],
      addItem,
    })
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
    fireEvent.click(screen.getByRole('button', { name: 'Volver a comprar' }))

    expect(addItem).toHaveBeenCalledWith({
      name: 'Huevos',
      brand: 'Camperos',
      stores: [],
      quantity: '12',
      ean: null,
    })
  })

  it('re-buys a ticket line via its row action sheet using rebuyItem', async () => {
    const bought = LECHE_BOUGHT
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [bought],
      purchases: [LECHE_TRIP],
    })
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Más opciones' }))
    const dialog = screen.getByRole('dialog', { name: 'Leche' })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Volver a comprar' }),
    )

    await waitFor(() =>
      expect(emptyHookResult.rebuyItem).toHaveBeenCalledWith('p1', 'b1'),
    )
  })

  it('leaves the stack alone after a ficha edit on a pending line', async () => {
    const pan = makeItem({ id: 'i1', name: 'Pan' })
    const correctItem = vi.fn(async () => pan)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [pan],
      correctItem,
    })
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)
    await renameInFicha('Pan', 'Pan integral')
    expect(correctItem).toHaveBeenCalledWith('i1', { name: 'Pan integral' })
    await act(async () => {})
    expect(emptyHookResult.refresh).not.toHaveBeenCalled()
  })

  it('renders the list name in the header', () => {
    render(
      <ListScreen
        listId="l1"
        listName="Mercado Semanal"
        listOwnerId="owner-1"
      />,
    )
    expect(
      screen.getByRole('heading', { name: 'Mercado Semanal' }),
    ).toBeInTheDocument()
  })

  it('opens ListActionSheet when menu button is clicked', () => {
    render(
      <ListScreen listId="l1" listName="Mercado Semanal" listOwnerId="u1" />,
    )
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    expect(
      screen.getByRole('dialog', { name: /Opciones de lista/i }),
    ).toBeInTheDocument()
  })

  it('renders emoji before the list name in the header when provided', () => {
    render(
      <ListScreen
        listId="l1"
        listName="Mercado Semanal"
        listEmoji="🛒"
        listOwnerId="owner-1"
      />,
    )
    const heading = screen.getByRole('heading')
    expect(heading.textContent).toContain('🛒')
    expect(heading.textContent).toContain('Mercado Semanal')
  })

  it('existing heading accessible name is unchanged when emoji is provided (emoji is aria-hidden)', () => {
    render(
      <ListScreen
        listId="l1"
        listName="Mercado Semanal"
        listEmoji="🛒"
        listOwnerId="owner-1"
      />,
    )
    expect(
      screen.getByRole('heading', { name: 'Mercado Semanal' }),
    ).toBeInTheDocument()
  })

  it('adds an autocomplete suggestion directly with brand and stores', async () => {
    vi.useFakeTimers()
    vi.mocked(api.getSuggestions).mockResolvedValue([
      { name: 'Leche', brand: 'Puleva', stores: ['Mercadona'] },
    ])

    render(
      <ListScreen listId="l1" listName="Mercado Semanal" listOwnerId="u1" />,
    )
    fireEvent.change(
      screen.getByRole('textbox', { name: /añadir producto/i }),
      {
        target: { value: 'Le' },
      },
    )

    await act(async () => {
      vi.advanceTimersByTime(300)
    })
    await waitFor(() =>
      expect(api.getSuggestions).toHaveBeenCalledWith(mockGetToken, 'Le'),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Leche' }))

    expect(emptyHookResult.addItem).toHaveBeenCalledWith({
      name: 'Leche',
      brand: 'Puleva',
      stores: ['Mercadona'],
      quantity: null,
    })
    vi.useRealTimers()
  })

  it('opens the brand editor inside the ficha → Marca and saves it with «Guardar»', async () => {
    const correctItemMock = vi.fn(async () => null)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [makeItem({ id: 'i1', name: 'Manzanas', brand: 'Hacendado' })],
      correctItem: correctItemMock,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(screen.getByRole('button', { name: /manzanas/i }))
    fireEvent.click(screen.getByRole('button', { name: /marca/i }))

    expect(document.querySelector('.tag-editor')).toBeInTheDocument()

    const input = document.querySelector('.tag-editor__input')!
    fireEvent.change(input, { target: { value: 'Danone' } })
    fireEvent.click(document.querySelector('.tag-editor__save')!)
    expect(correctItemMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(correctItemMock).toHaveBeenCalledWith('i1', { brand: 'Danone' })
  })

  it('never shows the other list of an older search under a new one', async () => {
    vi.useFakeTimers()
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [makeItem({ id: 'i1', name: 'Manzanas' })],
    })
    vi.mocked(api.searchPurchases).mockResolvedValue({ results: [] })
    vi.mocked(api.getElsewhereMatch)
      .mockResolvedValueOnce({
        list_id: 'l2',
        list_name: 'Casa',
        last_purchased_at: null,
      })
      .mockReturnValueOnce(new Promise(() => {}))
    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Buscar en la lista' }))
    const search = screen.getByRole('textbox', { name: 'Buscar en la lista' })

    fireEvent.change(search, { target: { value: 'leche' } })
    await act(() => vi.advanceTimersByTimeAsync(300))
    expect(screen.getByText('Casa')).toBeInTheDocument()

    fireEvent.change(search, { target: { value: 'pan' } })
    await act(() => vi.advanceTimersByTimeAsync(300))
    expect(
      screen.getByRole('button', { name: 'Añadir «pan»' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Casa')).not.toBeInTheDocument()
  })

  it('adding a missing search term with an own brand carries its store', async () => {
    const addItemMock = vi.fn(async () => null)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [makeItem({ id: 'i1', name: 'Manzanas' })],
      addItem: addItemMock,
    })
    vi.mocked(api.getElsewhereMatch).mockResolvedValue(null)
    vi.mocked(api.searchPurchases).mockResolvedValue({ results: [] } as never)

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(screen.getByRole('button', { name: 'Buscar en la lista' }))
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Buscar en la lista' }),
      {
        target: { value: 'leche #Hacendado' },
      },
    )
    fireEvent.click(await screen.findByRole('button', { name: /Añadir «/ }))

    expect(addItemMock).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'leche',
        brand: 'Hacendado',
        stores: ['Mercadona'],
      }),
    )
  })

  it('hides the back button while searching and returns focus to the search button on Escape or clear', () => {
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [makeItem({ id: 'i1', name: 'Manzanas', stores: ['Mercadona'] })],
    })

    render(
      <ListScreen
        listId="l1"
        listName="Test"
        listOwnerId="u1"
        onBack={vi.fn()}
      />,
    )

    expect(screen.getByLabelText('Volver a las listas')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Buscar en la lista' }))
    expect(
      screen.queryByLabelText('Volver a las listas'),
    ).not.toBeInTheDocument()
    const filterBar = document.querySelector('.filter-bar')
    expect(filterBar).toHaveAttribute('inert')
    expect(filterBar).toHaveAttribute('aria-hidden', 'true')
    const input = screen.getByRole('textbox', { name: 'Buscar en la lista' })
    expect(input).toHaveFocus()

    fireEvent.keyDown(input, { key: 'Escape' })
    fireEvent.animationEnd(screen.getByRole('search'))
    expect(screen.getByLabelText('Volver a las listas')).toBeInTheDocument()
    expect(filterBar).not.toHaveAttribute('inert')
    expect(filterBar).not.toHaveAttribute('aria-hidden')
    expect(filterBar).not.toHaveClass('filter-bar--hidden')
    expect(
      screen.getByRole('button', { name: 'Buscar en la lista' }),
    ).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: 'Buscar en la lista' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar búsqueda' }))
    fireEvent.animationEnd(screen.getByRole('search'))
    expect(
      screen.getByRole('button', { name: 'Buscar en la lista' }),
    ).toHaveFocus()
  })

  it('opens the stores editor inside the ficha → Tiendas and saves it with «Guardar»', async () => {
    const correctItemMock = vi.fn(async () => null)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [makeItem({ id: 'i1', name: 'Manzanas', stores: ['Mercadona'] })],
      correctItem: correctItemMock,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(screen.getByRole('button', { name: /manzanas/i }))
    fireEvent.click(screen.getByRole('button', { name: /tiendas/i }))

    expect(document.querySelector('.store-editor')).toBeInTheDocument()

    const input = screen.getByRole('textbox', { name: /nueva tienda/i })
    fireEvent.change(input, { target: { value: 'Carrefour' } })
    fireEvent.click(screen.getByRole('button', { name: /añadir tienda/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(correctItemMock).toHaveBeenCalledWith('i1', {
      stores: ['Mercadona', 'Carrefour'],
    })
  })

  it('renders one filter chip per store across spelling variants', () => {
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [
        makeItem({ id: 'i1', name: 'Pan', stores: ['Ahorramás'] }),
        makeItem({ id: 'i2', name: 'Queso', stores: ['AHORRA MAS'] }),
        makeItem({ id: 'i3', name: 'Sal', stores: ['Lidl'] }),
      ],
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    const filterBar = within(
      document.querySelector('.filter-bar') as HTMLElement,
    )
    expect(
      filterBar.getByRole('button', { name: 'Ahorramás' }),
    ).toBeInTheDocument()
    expect(
      filterBar.queryByRole('button', { name: 'AHORRA MAS' }),
    ).not.toBeInTheDocument()
    expect(filterBar.getByRole('button', { name: 'Lidl' })).toBeInTheDocument()
  })

  it('labels chips and item rows with the registry canonical name', () => {
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [makeItem({ id: 'i1', name: 'Pan', stores: ['ahorra mas'] })],
      storeEntries: [{ store_key: 'ahorramas', display_name: 'Ahorramas' }],
      displayStore: (raw: string) =>
        raw.toLowerCase().replace(/\s/g, '') === 'ahorramas'
          ? 'Ahorramas'
          : raw,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    const filterBar = within(
      document.querySelector('.filter-bar') as HTMLElement,
    )
    expect(
      filterBar.getByRole('button', { name: 'Ahorramas' }),
    ).toBeInTheDocument()
    expect(document.querySelector('.item-list__store-label')).toHaveTextContent(
      'Ahorramas',
    )
    expect(document.querySelector('.item-card__meta')).not.toBeInTheDocument()
  })

  it('opens the product ficha when the row is tapped and handles rename', async () => {
    const correctItemMock = vi.fn(async () => null)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [makeItem({ id: 'i1', name: 'Manzanas' })],
      correctItem: correctItemMock,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(screen.getByRole('button', { name: /manzanas/i }))

    expect(screen.getByRole('dialog', { name: 'Manzanas' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /nombre/i }))
    const input = screen.getByRole('textbox', { name: 'Nombre del producto' })
    fireEvent.change(input, { target: { value: 'Manzanas Rojas' } })
    fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(correctItemMock).toHaveBeenCalledWith('i1', {
      name: 'Manzanas Rojas',
    })
  })

  it('opens the row action sheet and deletes after the 3s undo window', async () => {
    const removeItemMock = vi.fn(async () => {})
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [makeItem({ id: 'i1', name: 'Manzanas' })],
      removeItem: removeItemMock,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))

      expect(
        screen.getByRole('dialog', { name: 'Manzanas' }),
      ).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }))
      expect(removeItemMock).not.toHaveBeenCalled()

      await act(async () => {
        vi.advanceTimersByTime(3200)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(removeItemMock).toHaveBeenCalledWith('i1')
  })

  it('a found EAN search adds the product directly and clears the bar', async () => {
    const addItemMock = vi.fn(async () =>
      makeItem({ id: 'i-ean', name: 'Tomates', ean: '8412345678901' }),
    )
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      addItem: addItemMock,
    })

    vi.mocked(api.getBarcode).mockResolvedValueOnce({
      ean: '8412345678901',
      name: 'Tomates',
      brand: 'Orlando',
      stores: ['Carrefour'],
      pack: null,
      list_pack: null,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    const input = screen.getByRole('textbox', { name: /añadir producto/i })
    fireEvent.change(input, { target: { value: '|8412345678901' } })

    const searchButton = screen.getByRole('button', {
      name: /buscar producto/i,
    })
    fireEvent.click(searchButton)

    await waitFor(() => {
      expect(addItemMock).toHaveBeenCalledWith({
        name: 'Tomates',
        brand: 'Orlando',
        stores: [],
        quantity: null,
        ean: '8412345678901',
      })
    })
    expect(input).toHaveValue('')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Añadido Tomates',
    )
    expect(screen.getByRole('button', { name: 'Ajustar' })).toBeInTheDocument()
  })

  it('a typed sigil next to the code wins over the lookup', async () => {
    const addItemMock = vi.fn(async () => null)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      addItem: addItemMock,
    })

    vi.mocked(api.getBarcode).mockResolvedValueOnce({
      ean: '8412345678901',
      name: 'Tomates',
      brand: 'Carrefour',
      stores: ['Carrefour'],
      pack: null,
      list_pack: null,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.change(
      screen.getByRole('textbox', { name: /añadir producto/i }),
      {
        target: { value: '#Hacendado @Mercadona |8412345678901' },
      },
    )
    fireEvent.click(screen.getByRole('button', { name: /buscar producto/i }))

    await waitFor(() => {
      expect(addItemMock).toHaveBeenCalledWith({
        name: 'Tomates',
        brand: 'Hacendado',
        stores: ['Mercadona'],
        quantity: null,
        ean: '8412345678901',
      })
    })
  })

  it('a typed own brand carries its inferred store through the search add', async () => {
    const addItemMock = vi.fn(async () => null)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      addItem: addItemMock,
    })

    vi.mocked(api.getBarcode).mockResolvedValueOnce({
      ean: '8412345678901',
      name: 'Tomates',
      brand: 'Carrefour',
      stores: ['Carrefour'],
      pack: null,
      list_pack: null,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.change(
      screen.getByRole('textbox', { name: /añadir producto/i }),
      {
        target: { value: '#Hacendado |8412345678901' },
      },
    )
    fireEvent.click(screen.getByRole('button', { name: /buscar producto/i }))

    await waitFor(() => {
      expect(addItemMock).toHaveBeenCalledWith({
        name: 'Tomates',
        brand: 'Hacendado',
        stores: ['Mercadona'],
        quantity: null,
        ean: '8412345678901',
      })
    })
  })

  it('a looked-up own brand carries its store through the search add', async () => {
    const addItemMock = vi.fn(async () => null)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      addItem: addItemMock,
    })

    vi.mocked(api.getBarcode).mockResolvedValueOnce({
      ean: '8480000123456',
      name: 'Estropajo fregasuelos',
      brand: 'Bosque Verde',
      stores: [],
      pack: null,
      list_pack: null,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.change(
      screen.getByRole('textbox', { name: /añadir producto/i }),
      { target: { value: '|8480000123456' } },
    )
    fireEvent.click(screen.getByRole('button', { name: /buscar producto/i }))

    await waitFor(() => {
      expect(addItemMock).toHaveBeenCalledWith({
        name: 'Estropajo fregasuelos',
        brand: 'Bosque Verde',
        stores: ['Mercadona'],
        quantity: null,
        ean: '8480000123456',
      })
    })
  })

  it('a camera read adds the product, closes the scanner, and Ajustar opens the ficha', async () => {
    const created = makeItem({
      id: 'i-scan',
      name: 'Cacahuetes dulces',
      ean: '8412345678901',
    })
    const addItemMock = vi.fn(async () => created)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [created],
      addItem: addItemMock,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(
      screen.getByRole('button', { name: /escanear código de barras/i }),
    )
    fireEvent.click(screen.getByText('Escanear producto (mock)'))

    await waitFor(() => {
      expect(addItemMock).toHaveBeenCalledWith({
        name: 'Cacahuetes dulces',
        brand: 'Hacendado',
        stores: ['Mercadona'],
        quantity: null,
        ean: '8412345678901',
      })
    })
    expect(
      screen.queryByText('Escanear producto (mock)'),
    ).not.toBeInTheDocument()

    const toast = await screen.findByRole('alert')
    expect(toast).toHaveTextContent('Añadido Cacahuetes dulces')

    fireEvent.click(screen.getByRole('button', { name: 'Ajustar' }))
    expect(
      screen.getByRole('dialog', { name: 'Cacahuetes dulces' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('a duplicate camera read shows no «Añadido» toast', async () => {
    const addItemMock = vi.fn(async () => null)
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      addItem: addItemMock,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(
      screen.getByRole('button', { name: /escanear código de barras/i }),
    )
    fireEvent.click(screen.getByText('Escanear producto (mock)'))

    await waitFor(() => expect(addItemMock).toHaveBeenCalled())
    expect(
      screen.queryByRole('button', { name: 'Ajustar' }),
    ).not.toBeInTheDocument()
  })

  it('an unknown code opens the bar pre-filled with its sigil', async () => {
    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(
      screen.getByRole('button', { name: /escanear código de barras/i }),
    )
    fireEvent.click(screen.getByText('Escanear desconocido (mock)'))

    expect(
      screen.queryByText('Escanear desconocido (mock)'),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('textbox', { name: /añadir producto/i }),
    ).toHaveValue('|8410188012374')
  })

  it('accepts an inline suggestion, adding it with its average quantity', async () => {
    const addItemMock = vi.fn()
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [makeItem({ id: 'i1', name: 'Pan' })],
      addItem: addItemMock,
    })

    vi.mocked(api.getDueSuggestions).mockResolvedValueOnce([
      {
        name: 'Yogur',
        brand: 'Danone',
        stores: ['Mercadona'],
        days_overdue: 1,
        dismissal_ttl_days: 7,
        median_interval_days: 7,
        days_since_last: 8,
        avg_quantity: 2,
      },
    ])

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    const acceptBtn = await screen.findByRole('button', {
      name: /añadir Yogur/i,
    })
    expect(screen.getByText('Sueles comprar')).toBeInTheDocument()

    fireEvent.click(acceptBtn)

    expect(addItemMock).toHaveBeenCalledWith({
      name: 'Yogur',
      brand: 'Danone',
      stores: ['Mercadona'],
      quantity: '2',
    })
  })

  it('dismisses an inline suggestion, recording a TTL so it stays hidden', async () => {
    localStorage.clear()
    resetDismissals()
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [makeItem({ id: 'i1', name: 'Pan' })],
    })

    vi.mocked(api.getDueSuggestions).mockResolvedValueOnce([
      {
        name: 'Yogur',
        brand: 'Danone',
        stores: ['Mercadona'],
        days_overdue: 1,
        dismissal_ttl_days: 7,
        median_interval_days: 7,
        days_since_last: 8,
        avg_quantity: 2,
      },
    ])

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    await screen.findByRole('button', { name: /añadir Yogur/i })
    fireEvent.click(
      screen.getByRole('button', { name: /descartar sugerencia/i }),
    )

    expect(
      screen.queryByRole('button', { name: /añadir Yogur/i }),
    ).not.toBeInTheDocument()
    expect(isDismissed('Yogur')).toBe(true)
  })

  it('handles cloning a purchased item from the row action sheet', async () => {
    const addItemMock = vi.fn()
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [
        makeItem({
          id: 'i1',
          name: 'Manzanas',
          purchased: true,
          purchased_at: TODAY,
        }),
      ],
      addItem: addItemMock,
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))

    fireEvent.click(screen.getByRole('button', { name: /volver a comprar/i }))

    expect(addItemMock).toHaveBeenCalledWith({
      name: 'Manzanas',
      brand: null,
      stores: [],
      quantity: null,
      ean: null,
    })
  })

  it('offers no price entry for pending or in-cart items', () => {
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [
        makeItem({ id: 'i1', name: 'Manzanas' }),
        makeItem({
          id: 'i2',
          name: 'Peras',
          purchased: true,
          purchased_at: TODAY,
        }),
      ],
    })

    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)

    fireEvent.click(screen.getByRole('button', { name: /manzanas/i }))
    expect(
      screen.queryByRole('button', { name: /historial de precios/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /registrar precio/i }),
    ).not.toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })

    fireEvent.click(screen.getByRole('button', { name: /peras/i }))
    expect(
      screen.queryByRole('button', { name: /historial de precios/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /registrar precio/i }),
    ).not.toBeInTheDocument()
  })
})

describe('cost totals', () => {
  function renderWithItems(items: ListItem[]) {
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items,
    })
    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)
  }

  it('shows total for unpurchased items when all are priced', () => {
    renderWithItems([
      makeItem({ id: '1', price: 2.5 }),
      makeItem({ id: '2', price: 1.0 }),
    ])
    expect(screen.getByText(/3[,.]50/)).toBeInTheDocument()
    expect(
      document.querySelector('.item-list__label-cost'),
    ).not.toHaveTextContent('≥')
  })

  it('shows ≥ prefix when some unpurchased items lack a price', () => {
    renderWithItems([makeItem({ id: '1', price: 2.0 }), makeItem({ id: '2' })])
    expect(
      document.querySelector('.item-list__label-cost')?.textContent,
    ).toMatch(/≥/)
  })

  it('applies plain quantity multiplier', () => {
    renderWithItems([makeItem({ id: '1', price: 2.0, quantity: '3' })])
    expect(screen.getByText(/6[,.]00/)).toBeInTheDocument()
  })

  it('applies SI quantity to per-kg price', () => {
    renderWithItems([
      makeItem({ id: '1', price: 10, price_per: 'KILOGRAM', quantity: '500g' }),
    ])
    expect(screen.getByText(/5[,.]00/)).toBeInTheDocument()
  })

  it('treats SI quantity as pack descriptor for unit-priced item', () => {
    renderWithItems([makeItem({ id: '1', price: 1.5, quantity: '500g' })])
    expect(
      document.querySelector('.item-list__label-cost')?.textContent,
    ).toMatch(/1[,.]50/)
    expect(
      document.querySelector('.item-list__label-cost')?.textContent,
    ).not.toMatch(/≥/)
  })

  it('renders no cost badge when per-kg item has no usable unit in quantity', () => {
    renderWithItems([
      makeItem({ id: '1', price: 10, price_per: 'KILOGRAM', quantity: '2' }),
    ])
    expect(
      document.querySelector('.item-list__label-cost'),
    ).not.toBeInTheDocument()
  })

  it('renders no cost badge when no items have prices', () => {
    renderWithItems([makeItem({ id: '1' }), makeItem({ id: '2' })])
    expect(
      document.querySelector('.item-list__label-cost'),
    ).not.toBeInTheDocument()
  })
})

const receiptAt = (julyDay: number) => new Date(2026, 6, julyDay).toISOString()

const scannedLine = {
  receipt_name: 'LECHE ENTERA',
  price_type: 'UNIT' as const,
  unit_price: 1,
  line_total: 1,
  quantity: null,
  pack: null,
  suggested_item_id: null,
}

describe('receipt price confirmation toast', () => {
  const mockScanResult: ReceiptScanResult = {
    scan_id: 'scan-1',
    store: 'Mercadona',
    receipt_date: receiptAt(20),
    receipt_total: 10,
    matched: [],
    unmatched: [scannedLine],
    target_purchase: null,
    photo_stored: true,
    photo_storage_enabled: true,
  }

  beforeEach(() => {
    vi.mocked(api.scanReceipt).mockResolvedValue(mockScanResult)
  })

  async function openReceiptSheetAndConfirm() {
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement
    const file = new File(['x'], 'receipt.jpg', { type: 'image/jpeg' })
    fireEvent.change(fileInput, { target: { files: [file] } })
    fireEvent.click(await screen.findByText('Confirmar (mock)'))
  }

  it('reports only the price clause when nothing was created', async () => {
    vi.mocked(api.submitReceiptPrices).mockResolvedValue({
      items_updated: 2,
      items_created: 0,
      items_skipped: 0,
    })
    await openReceiptSheetAndConfirm()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('2 precios actualizados')
    expect(alert).not.toHaveTextContent('artículo')
  })

  it('says out loud when the backend refused lines already under a ticket', async () => {
    vi.mocked(api.submitReceiptPrices).mockResolvedValue({
      items_updated: 1,
      items_created: 0,
      items_skipped: 2,
    })
    await openReceiptSheetAndConfirm()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('2 líneas ya en otro ticket')
  })

  function pick(container: HTMLElement, name: string, type: string) {
    const file = new File(['x'], name, { type })
    fireEvent.change(container.querySelector('input[type="file"]')!, {
      target: { files: [file] },
    })
    return file
  }

  function renderAndPick(name = 'receipt.jpg', type = 'image/jpeg') {
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    return { container, file: pick(container, name, type) }
  }

  function apiError(status: number, detail: string) {
    const err = new api.ApiError(status, detail)
    err.status = status
    err.message = JSON.stringify({ detail })
    return err
  }

  it('scans the reduced copy, with no pages for a photo', async () => {
    const reduced = new File(['y'], 'receipt.jpg', { type: 'image/jpeg' })
    vi.mocked(shrinkReceipt).mockResolvedValueOnce(reduced)
    renderAndPick('ticket.heic', 'image/heic')

    await screen.findByText('Confirmar (mock)')
    expect(api.scanReceipt).toHaveBeenCalledExactlyOnceWith(
      mockGetToken,
      'list1',
      reduced,
      null,
      null,
    )
    expect(countPdfPages).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('sends the page count of a PDF', async () => {
    const { file } = renderAndPick('ticket.pdf', 'application/pdf')

    await screen.findByText('Confirmar (mock)')
    expect(api.scanReceipt).toHaveBeenCalledWith(
      mockGetToken,
      'list1',
      file,
      null,
      3,
    )
  })

  it('opens the review and says so when no copy was kept', async () => {
    vi.mocked(api.scanReceipt).mockResolvedValue({
      ...mockScanResult,
      photo_stored: false,
    })
    renderAndPick()

    await screen.findByText('Confirmar (mock)')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ticket leído, pero no se pudo guardar una copia',
    )
  })

  it('opens the review with no warning when storage is off', async () => {
    vi.mocked(api.scanReceipt).mockResolvedValue({
      ...mockScanResult,
      photo_stored: false,
      photo_storage_enabled: false,
    })
    renderAndPick()

    await screen.findByText('Confirmar (mock)')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('retries a failed read with the same photo', async () => {
    vi.mocked(api.scanReceipt).mockRejectedValueOnce(
      apiError(502, 'receipt_unreadable'),
    )
    const { file } = renderAndPick()

    const sheet = await screen.findByRole('dialog', {
      name: 'No se pudo leer el ticket',
    })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Reintentar' }))

    await screen.findByText('Confirmar (mock)')
    expect(sheet).not.toBeInTheDocument()
    expect(vi.mocked(api.scanReceipt).mock.calls.map((c) => c[2])).toEqual([
      file,
      file,
    ])
  })

  it.each([
    ['a lost connection', () => new TypeError('Failed to fetch')],
    ['a server failure', () => apiError(500, 'down')],
    ['a server that is down', () => apiError(503, 'down')],
    ['too many requests', () => apiError(429, 'slow down')],
  ])('offers a retry after %s', async (_, failure) => {
    vi.mocked(api.scanReceipt).mockRejectedValue(failure())
    renderAndPick()

    expect(
      await screen.findByRole('dialog', {
        name: 'No se pudo procesar el ticket',
      }),
    ).toBeInTheDocument()
  })

  it.each([
    [415, 'Unsupported receipt content type'],
    [503, 'Receipt reading is not configured'],
  ])('offers no retry when it cannot help: %i %s', async (status, detail) => {
    vi.mocked(api.scanReceipt).mockRejectedValue(apiError(status, detail))
    renderAndPick()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo procesar el ticket',
    )
    expect(
      screen.queryByRole('button', { name: 'Reintentar' }),
    ).not.toBeInTheDocument()
  })

  it('keeps the photo when a retry is tapped offline', async () => {
    vi.mocked(api.scanReceipt).mockRejectedValue(new TypeError('offline'))
    renderAndPick()
    const retry = await screen.findByRole('button', { name: 'Reintentar' })

    act(() => reportRequestOutcome(false))
    fireEvent.click(retry)

    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión')
    expect(retry).toBeInTheDocument()
    expect(api.scanReceipt).toHaveBeenCalledTimes(1)
    act(() => reportRequestOutcome(true))
  })

  function rejectApply(status: number, detail: string) {
    const err = new api.ApiError(status, JSON.stringify({ detail }))
    err.status = status
    err.message = JSON.stringify({ detail })
    vi.mocked(api.submitReceiptPrices).mockRejectedValue(err)
  }

  it('closes the review as saved when a retry finds the scan already on a purchase', async () => {
    rejectApply(409, 'scan_already_linked')
    await openReceiptSheetAndConfirm()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('El ticket ya estaba guardado')
    await waitFor(() =>
      expect(screen.queryByText('Confirmar (mock)')).not.toBeInTheDocument(),
    )
  })

  it('keeps the review open when the apply fails for any other reason', async () => {
    rejectApply(409, 'purchase_not_closed')
    await openReceiptSheetAndConfirm()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('No se pudieron guardar los precios')
    expect(screen.getByText('Confirmar (mock)')).toBeInTheDocument()
  })

  it('reports only the created-items clause when no prices changed', async () => {
    vi.mocked(api.submitReceiptPrices).mockResolvedValue({
      items_updated: 0,
      items_created: 3,
      items_skipped: 0,
    })
    await openReceiptSheetAndConfirm()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('3 artículos añadidos')
    expect(alert).not.toHaveTextContent('precio')
  })

  it('reports both clauses when prices and new items are both present', async () => {
    vi.mocked(api.submitReceiptPrices).mockResolvedValue({
      items_updated: 1,
      items_created: 1,
      items_skipped: 0,
    })
    await openReceiptSheetAndConfirm()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('1 precio actualizado · 1 artículo añadido')
  })

  it('falls back to a neutral toast when nothing changed', async () => {
    vi.mocked(api.submitReceiptPrices).mockResolvedValue({
      items_updated: 0,
      items_created: 0,
      items_skipped: 0,
    })
    await openReceiptSheetAndConfirm()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('No se guardó nada')
  })

  it('calls submitReceiptPrices with the payload the sheet produced, not just a truthy shape', async () => {
    vi.mocked(api.submitReceiptPrices).mockResolvedValue({
      items_updated: 0,
      items_created: 1,
      items_skipped: 0,
    })
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement
    const file = new File(['x'], 'receipt.jpg', { type: 'image/jpeg' })
    fireEvent.change(fileInput, { target: { files: [file] } })
    fireEvent.click(
      await screen.findByText('Confirmar con artículo nuevo (mock)'),
    )
    await waitFor(() =>
      expect(api.submitReceiptPrices).toHaveBeenCalledTimes(1),
    )
    expect(api.submitReceiptPrices).toHaveBeenCalledWith(
      mockGetToken,
      'list1',
      {
        scan_id: 'scan-1',
        receipt_date: receiptAt(20),
        store: 'Mercadona',
        receipt_total: 10,
        patches: [],
        new_items: [mockNewItem],
        mappings: [],
        purchase_id: null,
      },
    )
  })
})

describe('targeted receipt attach (25b)', () => {
  const closedTrip = { ...LECHE_TRIP, total: 8.13 }

  beforeEach(() => {
    vi.mocked(AuthContext.useAuth).mockReturnValue({
      user: {
        id: 'u1',
        displayName: 'Alice',
        photoUrl: null,
        email: 'alice@example.com',
        features: [],
        receiptConsent: 'granted',
        classifyConsent: null,
      },
      getToken: mockGetToken,
      signIn: vi.fn(),
      signOut: vi.fn(),
      loading: false,
      isWaitlisted: false,
      recordReceiptConsent: vi.fn(),
      recordClassifyConsent: vi.fn(),
    })
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      purchases: [closedTrip],
    })
    vi.mocked(api.scanReceipt).mockResolvedValue({
      scan_id: 'scan-t1',
      store: 'Mercadona',
      receipt_date: receiptAt(21),
      receipt_total: 8.13,
      matched: [],
      unmatched: [scannedLine],
      target_purchase: null,
      photo_stored: true,
      photo_storage_enabled: true,
    })
    vi.mocked(api.submitReceiptPrices).mockResolvedValue({
      items_updated: 1,
      items_created: 0,
      items_skipped: 0,
    })
  })

  function pickFile(container: HTMLElement) {
    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement
    fireEvent.change(fileInput, {
      target: { files: [new File(['x'], 'receipt', { type: 'image/jpeg' })] },
    })
  }

  async function tapDashedThumb() {
    fireEvent.click(
      await screen.findByRole('button', { name: 'Escanear el ticket' }),
    )
    await screen.findByText('Tomar foto')
  }

  it('sends the tapped purchase through the match and the apply', async () => {
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    await tapDashedThumb()
    pickFile(container)
    await waitFor(() => expect(api.scanReceipt).toHaveBeenCalledTimes(1))
    expect(api.scanReceipt).toHaveBeenCalledWith(
      mockGetToken,
      'list1',
      expect.any(File),
      'p1',
      null,
    )
    fireEvent.click(await screen.findByText('Confirmar (mock)'))
    await waitFor(() =>
      expect(api.submitReceiptPrices).toHaveBeenCalledTimes(1),
    )
    expect(api.submitReceiptPrices).toHaveBeenCalledWith(
      mockGetToken,
      'list1',
      expect.objectContaining({ purchase_id: 'p1' }),
    )
  })

  it('applies an untargeted scan onto the purchase the server picked for its day', async () => {
    vi.mocked(api.scanReceipt).mockResolvedValueOnce({
      scan_id: 'scan-t2',
      store: 'Mercadona',
      receipt_date: receiptAt(21),
      receipt_total: 8.13,
      matched: [],
      unmatched: [scannedLine],
      target_purchase: {
        id: 'p1',
        store: 'Mercadona',
        opened_at: '2026-07-21T09:00:00',
        total: 8.13,
      },
      photo_stored: true,
      photo_storage_enabled: true,
    })
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    pickFile(container)
    await waitFor(() =>
      expect(api.scanReceipt).toHaveBeenCalledWith(
        mockGetToken,
        'list1',
        expect.any(File),
        null,
        null,
      ),
    )
    fireEvent.click(await screen.findByText('Confirmar (mock)'))
    await waitFor(() =>
      expect(api.submitReceiptPrices).toHaveBeenCalledWith(
        mockGetToken,
        'list1',
        expect.objectContaining({ purchase_id: 'p1' }),
      ),
    )
  })

  it('dismissing the source picker clears the aim for the next scan', async () => {
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    await tapDashedThumb()
    fireEvent.keyDown(document, { key: 'Escape' })
    pickFile(container)
    await waitFor(() => expect(api.scanReceipt).toHaveBeenCalledTimes(1))
    expect(api.scanReceipt).toHaveBeenCalledWith(
      mockGetToken,
      'list1',
      expect.any(File),
      null,
      null,
    )
  })

  it('closing the review clears the aim for the next scan', async () => {
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    await tapDashedThumb()
    pickFile(container)
    fireEvent.click(await screen.findByText('Cerrar (mock)'))
    pickFile(container)
    await waitFor(() => expect(api.scanReceipt).toHaveBeenCalledTimes(2))
    expect(api.scanReceipt).toHaveBeenLastCalledWith(
      mockGetToken,
      'list1',
      expect.any(File),
      null,
      null,
    )
  })

  async function failTargetedScan() {
    vi.mocked(api.scanReceipt).mockRejectedValueOnce(new TypeError('offline'))
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    await tapDashedThumb()
    pickFile(container)
    await screen.findByRole('button', { name: 'Reintentar' })
    return container
  }

  const scannedPurchases = () =>
    vi.mocked(api.scanReceipt).mock.calls.map((call) => call[3])

  it('a retry keeps aiming at the tapped purchase', async () => {
    await failTargetedScan()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))

    await screen.findByText('Confirmar (mock)')
    expect(scannedPurchases()).toEqual(['p1', 'p1'])
  })

  it('another photo keeps aiming at the tapped purchase', async () => {
    const container = await failTargetedScan()
    fireEvent.click(screen.getByRole('button', { name: 'Elegir otra foto' }))
    await screen.findByText('Tomar foto')
    pickFile(container)

    await screen.findByText('Confirmar (mock)')
    expect(scannedPurchases()).toEqual(['p1', 'p1'])
  })

  it('cancelling a failed scan clears the aim for the next one', async () => {
    const container = await failTargetedScan()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    pickFile(container)

    await screen.findByText('Confirmar (mock)')
    expect(scannedPurchases()).toEqual(['p1', null])
  })

  const illegibleScan: ReceiptScanResult = {
    scan_id: 'scan-t1',
    store: 'Mercadona',
    receipt_date: null,
    receipt_total: null,
    matched: [],
    unmatched: [],
    target_purchase: null,
    photo_stored: true,
    photo_storage_enabled: true,
  }

  it('a targeted illegible read stores the capture on the purchase and toasts', async () => {
    vi.mocked(api.scanReceipt).mockResolvedValue(illegibleScan)
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    await tapDashedThumb()
    pickFile(container)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'No se pudo leer el ticket, pero la foto queda guardada en la compra',
    )
    expect(
      screen.queryByRole('dialog', { name: 'No se lee el ticket' }),
    ).not.toBeInTheDocument()
    expect(api.scanReceipt).toHaveBeenCalledWith(
      mockGetToken,
      'list1',
      expect.any(File),
      'p1',
      null,
    )
  })

  it('an untargeted illegible read stores the capture and opens the rescue', async () => {
    vi.mocked(api.scanReceipt).mockResolvedValue(illegibleScan)
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    pickFile(container)
    await screen.findByRole('dialog', { name: 'No se lee el ticket' })
    expect(
      screen.getByText(
        'Se distinguen la tienda y el total; la foto se guarda con la compra',
      ),
    ).toBeInTheDocument()
    expect(api.scanReceipt).toHaveBeenCalledWith(
      mockGetToken,
      'list1',
      expect.any(File),
      null,
      null,
    )
  })

  it('a targeted illegible read of a photo that was not stored promises nothing', async () => {
    vi.mocked(api.scanReceipt).mockResolvedValue({
      ...illegibleScan,
      photo_stored: false,
    })
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    await tapDashedThumb()
    pickFile(container)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('No se pudo leer el ticket')
    expect(alert).not.toHaveTextContent('guardada')
  })

  it('the rescue says when the photo was not stored', async () => {
    vi.mocked(api.scanReceipt).mockResolvedValue({
      ...illegibleScan,
      photo_stored: false,
    })
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    pickFile(container)
    expect(
      await screen.findByText(
        'Se distinguen la tienda y el total; la foto no se puede guardar',
      ),
    ).toBeInTheDocument()
  })

  it('the rescue offers the date the server read', async () => {
    vi.mocked(api.scanReceipt).mockResolvedValue({
      scan_id: 'scan-t1',
      store: 'Mercadona',
      receipt_date: receiptAt(20),
      receipt_total: null,
      matched: [],
      unmatched: [],
      target_purchase: null,
      photo_stored: true,
      photo_storage_enabled: true,
    })
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    pickFile(container)
    const sheet = await screen.findByRole('dialog', {
      name: 'No se lee el ticket',
    })
    fireEvent.click(within(sheet).getByRole('button', { name: /jul/ }))
    expect(
      container.ownerDocument.querySelector('input[type="date"]'),
    ).toHaveValue('2026-07-20')
  })

  it('closes the rescue as already saved and refreshes the stack on a 409', async () => {
    vi.mocked(api.scanReceipt).mockResolvedValue(illegibleScan)
    const err = new api.ApiError(
      409,
      JSON.stringify({ detail: 'scan_already_linked' }),
    )
    err.status = 409
    err.message = JSON.stringify({ detail: 'scan_already_linked' })
    vi.mocked(api.manualPurchase).mockRejectedValueOnce(err)
    const { container } = render(
      <ListScreen listId="list1" listName="Test" listOwnerId="u1" />,
    )
    pickFile(container)
    const sheet = await screen.findByRole('dialog', {
      name: 'No se lee el ticket',
    })
    fireEvent.click(
      within(sheet).getByRole('button', {
        name: 'Guardar solo la tienda y el total',
      }),
    )
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('El ticket ya estaba guardado')
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'No se lee el ticket' }),
      ).not.toBeInTheDocument(),
    )
    await waitFor(() =>
      expect(emptyHookResult.refresh).toHaveBeenCalledTimes(1),
    )
  })
})

describe('ListScreen — offline refusal keeps user input', () => {
  beforeEach(() => {
    reportRequestOutcome(true)
  })

  afterEach(() => {
    reportRequestOutcome(true)
  })

  it('an offline submit toasts, keeps the typed input, and sends nothing', async () => {
    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)
    const input = screen.getByRole('textbox', { name: /añadir producto/i })
    fireEvent.change(input, { target: { value: 'Leche' } })

    act(() => reportRequestOutcome(false))
    fireEvent.click(screen.getByRole('button', { name: 'Añadir' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión')
    expect(input).toHaveValue('Leche')
    expect(emptyHookResult.addItem).not.toHaveBeenCalled()
    expect(api.createItem).not.toHaveBeenCalled()
  })
})

describe('price logging from the ficha', () => {
  beforeEach(() => {
    reportRequestOutcome(true)
  })

  afterEach(() => {
    reportRequestOutcome(true)
  })

  const record = makeItem({
    id: 'i1',
    name: 'Manzanas',
    stores: ['Mercadona'],
    purchased: true,
    purchased_at: YESTERDAY,
    purchase_id: 'p1',
    purchase_ends_at: YESTERDAY,
    purchase_store: 'Alcampo',
    price: 3.15,
  })

  const trip = {
    ...LECHE_TRIP,
    opened_at: YESTERDAY,
    tears_off_at: YESTERDAY,
    closed_at: YESTERDAY,
    store: 'Alcampo',
    total: 3.15,
  }

  async function correctThePrice(
    correctItem: ReturnType<
      typeof useListItemsModule.useListItems
    >['correctItem'],
  ) {
    vi.mocked(useListItemsModule.useListItems).mockReturnValue({
      ...emptyHookResult,
      items: [record],
      purchases: [trip],
      correctItem,
    })
    render(<ListScreen listId="l1" listName="Test" listOwnerId="u1" />)
    fireEvent.click(await screen.findByRole('button', { name: /manzanas/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^precio/i }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Precio' }), {
      target: { value: '2,95' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar' }))
  }

  it('saves the price with the line, refreshes the screen, then closes', async () => {
    const correctItem = vi.fn(async () => ({ ...record, price: 2.95 }))
    await correctThePrice(correctItem)

    expect(correctItem).toHaveBeenCalledWith('i1', {
      price: 2.95,
      price_per: null,
    })
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Guardar' }),
      ).not.toBeInTheDocument(),
    )
    expect(emptyHookResult.refresh).toHaveBeenCalledTimes(1)
  })

  it('a failed save keeps the sheet open with its draft', async () => {
    const correctItem = vi.fn(async () => null)
    await correctThePrice(correctItem)

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled(),
    )
    expect(screen.getByText(/2,95\s€\/ud/)).toBeInTheDocument()
  })
})

describe('the list stops being the reader’s after mount', () => {
  function apiError(status: number) {
    const err = new api.ApiError(status, 'answer')
    err.status = status
    return err
  }

  function suspectFromHook() {
    const suspect = vi.mocked(useListItemsModule.useListItems).mock.calls[0][3]
    expect(suspect).toBeDefined()
    return suspect!
  }

  it('confirms a suspicious answer with a re-read before evicting', async () => {
    vi.mocked(api.getList).mockRejectedValue(apiError(404))
    const onListGone = vi.fn()
    render(
      <ListScreen
        listId="l1"
        listName="Test"
        listOwnerId="u1"
        onListGone={onListGone}
      />,
    )

    await act(async () => {
      suspectFromHook()()
    })

    expect(api.getList).toHaveBeenCalledWith(mockGetToken, 'l1')
    await waitFor(() =>
      expect(onListGone).toHaveBeenCalledWith('l1', 'not_found'),
    )
  })

  it('reports forbidden when the re-read answers 403', async () => {
    vi.mocked(api.getList).mockRejectedValue(apiError(403))
    const onListGone = vi.fn()
    render(
      <ListScreen
        listId="l1"
        listName="Test"
        listOwnerId="u1"
        onListGone={onListGone}
      />,
    )

    await act(async () => {
      suspectFromHook()()
    })

    await waitFor(() =>
      expect(onListGone).toHaveBeenCalledWith('l1', 'forbidden'),
    )
  })

  it('one odd answer does not evict when the re-read lands clean', async () => {
    vi.mocked(api.getList).mockResolvedValue({} as never)
    const onListGone = vi.fn()
    render(
      <ListScreen
        listId="l1"
        listName="Test"
        listOwnerId="u1"
        onListGone={onListGone}
      />,
    )

    await act(async () => {
      suspectFromHook()()
    })

    expect(api.getList).toHaveBeenCalled()
    expect(onListGone).not.toHaveBeenCalled()
  })

  const openMenu = (props: Partial<Parameters<typeof ListScreen>[0]>) => {
    render(
      <ListScreen listId="l1" listName="Test" listOwnerId="u1" {...props} />,
    )
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
  }

  it('archiving tells the route whether the list was the default', async () => {
    const onArchived = vi.fn()
    openMenu({ isDefault: true, onArchived })
    fireEvent.click(screen.getByRole('button', { name: /^archivar lista/i }))
    await waitFor(() => expect(onArchived).toHaveBeenCalledWith(true))
    expect(api.archiveList).toHaveBeenCalledWith(expect.anything(), 'l1')
  })

  it('unarchiving stays on the list and says so', async () => {
    const onUnarchived = vi.fn()
    openMenu({ isArchived: true, onUnarchived })
    fireEvent.click(screen.getByRole('button', { name: /^desarchivar lista/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Lista desarchivada',
    )
    expect(onUnarchived).toHaveBeenCalled()
    expect(api.unarchiveList).toHaveBeenCalledWith(expect.anything(), 'l1')
  })

  it('a failed archive stays on the list with a toast', async () => {
    vi.mocked(api.archiveList).mockRejectedValue(apiError(500))
    const onArchived = vi.fn()
    openMenu({ onArchived })
    fireEvent.click(screen.getByRole('button', { name: /^archivar lista/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo archivar la lista',
    )
    expect(onArchived).not.toHaveBeenCalled()
  })

  it('tells the route the new emoji once it is saved', async () => {
    const onEmojiChange = vi.fn()
    openMenu({ listEmoji: '🛒', onEmojiChange })
    fireEvent.click(screen.getByRole('button', { name: 'Ninguno' }))
    await waitFor(() => expect(onEmojiChange).toHaveBeenCalledWith(null))
    expect(api.updateList).toHaveBeenCalledWith(expect.anything(), 'l1', {
      emoji: null,
    })
  })

  const renameTo = (name: string) => {
    const input = screen.getByRole('textbox', { name: 'Nombre de la lista' })
    fireEvent.change(input, { target: { value: name } })
    fireEvent.blur(input)
  }

  it('shows the new name while it saves, and the old one if it fails', async () => {
    let fail!: (err: Error) => void
    vi.mocked(api.updateList).mockReturnValueOnce(
      new Promise((_, reject) => (fail = reject)),
    )
    const onRename = vi.fn()
    openMenu({ onRename })
    renameTo('Casa')
    expect(
      await screen.findByRole('heading', { name: 'Casa' }),
    ).toBeInTheDocument()

    await act(async () => fail(new Error('Network')))
    expect(screen.getByRole('heading', { name: 'Test' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No se pudo renombrar la lista',
    )
    expect(onRename).not.toHaveBeenCalled()
  })

  it('keeps the new name once the route has it, and follows a later one', async () => {
    vi.mocked(api.updateList).mockResolvedValueOnce(null)
    const show = (listName: string) => (
      <ListScreen
        listId="l1"
        listName={listName}
        listOwnerId="u1"
        onRename={(name) => rerender(show(name))}
      />
    )
    const { rerender } = render(show('Test'))
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    await act(async () => renameTo('Casa'))
    expect(screen.getByRole('heading', { name: 'Casa' })).toBeInTheDocument()

    rerender(show('Piso'))
    expect(screen.getByRole('heading', { name: 'Piso' })).toBeInTheDocument()
  })

  it('goes back at once while a new name is still saving', async () => {
    vi.mocked(api.updateList).mockReturnValueOnce(new Promise(() => {}))
    const OpenList = () => {
      const navigate = useNavigate()
      return (
        <ListScreen
          listId="l1"
          listName="Test"
          listOwnerId="u1"
          onBack={() => navigate('/')}
        />
      )
    }
    render(
      <MemoryRouter initialEntries={['/lists/l1']}>
        <Routes>
          <Route path="/lists/:id" element={<OpenList />} />
          <Route path="/" element={<p>Inicio</p>} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    renameTo('Casa')
    await screen.findByRole('heading', { name: 'Casa' })
    fireEvent.click(screen.getByRole('button', { name: 'Volver a las listas' }))
    expect(await screen.findByText('Inicio')).toBeInTheDocument()
  })

  it('shows another list as it is while an edit of the first one saves', async () => {
    let fail!: (err: Error) => void
    vi.mocked(api.updateList).mockReturnValueOnce(
      new Promise((_, reject) => (fail = reject)),
    )
    const { rerender } = render(
      <ListScreen listId="l1" listName="Test" listOwnerId="u1" />,
    )
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    renameTo('Casa')
    await screen.findByRole('heading', { name: 'Casa' })

    rerender(<ListScreen listId="l2" listName="Fiesta" listOwnerId="u1" />)
    expect(screen.getByRole('heading', { name: 'Fiesta' })).toBeInTheDocument()
    await act(async () => fail(new Error('Network')))
    expect(screen.getByRole('heading', { name: 'Fiesta' })).toBeInTheDocument()
  })

  it('keeps the latest name when an earlier rename fails after it', async () => {
    let fail!: (err: Error) => void
    vi.mocked(api.updateList)
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
      .mockReturnValueOnce(new Promise(() => {}))
    openMenu({})
    renameTo('Casa')
    await screen.findByRole('heading', { name: 'Casa' })
    renameTo('Piso')
    await screen.findByRole('heading', { name: 'Piso' })
    await act(async () => fail(new Error('Network')))
    expect(screen.getByRole('heading', { name: 'Piso' })).toBeInTheDocument()
  })

  it('a failed emoji change goes back to the old emoji', async () => {
    let fail!: (err: Error) => void
    vi.mocked(api.updateList).mockReturnValueOnce(
      new Promise((_, reject) => (fail = reject)),
    )
    openMenu({ listEmoji: '🛒' })
    fireEvent.click(screen.getByRole('button', { name: 'Ninguno' }))
    await waitFor(() =>
      expect(
        document.querySelector('.list-options__emoji-tile'),
      ).toBeEmptyDOMElement(),
    )
    await act(async () => fail(new Error('Network')))
    expect(
      document.querySelector('.list-options__emoji-tile'),
    ).toHaveTextContent('🛒')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No se pudo cambiar el emoji',
    )
  })

  it('a default refused because the list is archived elsewhere is undone with a toast', async () => {
    vi.mocked(api.setDefaultList).mockRejectedValue(apiError(409))
    const onSetDefault = vi.fn()
    openMenu({ onSetDefault })
    const mark = screen.getByRole('switch', { name: 'Lista predeterminada' })
    fireEvent.click(mark)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo marcar como predeterminada',
    )
    expect(mark).toHaveAttribute('aria-checked', 'false')
    expect(onSetDefault).not.toHaveBeenCalled()
  })

  it('a deleted list leaves no copy on the device', async () => {
    vi.mocked(api.deleteList).mockResolvedValue(null)
    const onBack = vi.fn()
    render(
      <ListScreen
        listId="l1"
        listName="Test"
        listOwnerId="u1"
        onBack={onBack}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    fireEvent.click(screen.getByRole('button', { name: /eliminar lista/i }))
    fireEvent.click(screen.getByRole('button', { name: /sí, eliminar/i }))

    await waitFor(() => expect(onBack).toHaveBeenCalled())
    expect(deleteListCopy).toHaveBeenCalledWith('l1')
  })

  it('a delete answered 404 completes the tap instead of blaming it', async () => {
    vi.mocked(api.deleteList).mockRejectedValue(apiError(404))
    const onBack = vi.fn()
    render(
      <ListScreen
        listId="l1"
        listName="Test"
        listOwnerId="u1"
        onBack={onBack}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    fireEvent.click(screen.getByRole('button', { name: /eliminar lista/i }))
    fireEvent.click(screen.getByRole('button', { name: /sí, eliminar/i }))

    await waitFor(() => expect(onBack).toHaveBeenCalled())
    expect(deleteListCopy).toHaveBeenCalledWith('l1')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('a delete answered 403 evicts without the failure toast when confirmed', async () => {
    vi.mocked(api.deleteList).mockRejectedValue(apiError(403))
    vi.mocked(api.getList).mockRejectedValue(apiError(403))
    const onListGone = vi.fn()
    render(
      <ListScreen
        listId="l1"
        listName="Test"
        listOwnerId="u1"
        onListGone={onListGone}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    fireEvent.click(screen.getByRole('button', { name: /eliminar lista/i }))
    fireEvent.click(screen.getByRole('button', { name: /sí, eliminar/i }))

    await waitFor(() =>
      expect(onListGone).toHaveBeenCalledWith('l1', 'forbidden'),
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('a delete answered 403 keeps the toast when the re-read lands clean', async () => {
    vi.mocked(api.deleteList).mockRejectedValue(apiError(403))
    vi.mocked(api.getList).mockResolvedValue({} as never)
    const onListGone = vi.fn()
    render(
      <ListScreen
        listId="l1"
        listName="Test"
        listOwnerId="u1"
        onListGone={onListGone}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    fireEvent.click(screen.getByRole('button', { name: /eliminar lista/i }))
    fireEvent.click(screen.getByRole('button', { name: /sí, eliminar/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo eliminar la lista',
    )
    expect(onListGone).not.toHaveBeenCalled()
  })

  it('a successful self-removal in the members sheet leaves the screen', async () => {
    const onBack = vi.fn()
    render(
      <ListScreen
        listId="l1"
        listName="Test"
        listOwnerId="u1"
        onBack={onBack}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    fireEvent.click(screen.getByRole('button', { name: /miembros/i }))
    fireEvent.click(screen.getByText('Salir (mock)'))

    expect(onBack).toHaveBeenCalled()
    expect(deleteListCopy).toHaveBeenCalledWith('l1')
  })

  it('a suspicion from the members sheet reaches the confirming re-read', async () => {
    vi.mocked(api.getList).mockRejectedValue(apiError(404))
    const onListGone = vi.fn()
    render(
      <ListScreen
        listId="l1"
        listName="Test"
        listOwnerId="u1"
        onListGone={onListGone}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    fireEvent.click(screen.getByRole('button', { name: /miembros/i }))
    fireEvent.click(screen.getByText('Sospechar (mock)'))

    await waitFor(() =>
      expect(onListGone).toHaveBeenCalledWith('l1', 'not_found'),
    )
  })
})

describe('notification priming card', () => {
  let permission: push.PermissionState

  beforeEach(() => {
    localStorage.clear()
    markSharingIntent('l1')
    permission = 'default'
    vi.mocked(push.permissionState).mockImplementation(() => permission)
    vi.mocked(push.canReceivePush).mockReturnValue(true)
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
        }) as MediaQueryList,
    )
  })

  afterEach(() => {
    localStorage.clear()
    vi.mocked(window.matchMedia).mockRestore()
  })

  const invite = () =>
    screen.queryByRole('complementary', { name: 'Notificaciones' })
  const renderList = () =>
    render(<ListScreen listId="l1" listName="Mercado" listOwnerId="u1" />)
  const accept = () =>
    fireEvent.click(
      screen.getByRole('button', { name: 'Activar notificaciones' }),
    )

  it('says it is working, then confirms and retires the card', async () => {
    let finish: () => void = () => undefined
    vi.mocked(push.enablePush).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => {
            permission = 'granted'
            resolve('enabled')
          }
        }),
    )
    renderList()
    accept()

    expect(screen.getByText('Activando notificaciones…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ahora no' })).toBeNull()

    finish()
    await waitFor(() => expect(invite()).toBeNull())
    expect(screen.getByText('Notificaciones activadas')).toHaveClass('sr-only')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('retires the card on a denial, with no toast', async () => {
    vi.mocked(push.enablePush).mockImplementation(async () => {
      permission = 'denied'
      return 'not-granted'
    })
    renderList()
    accept()

    await waitFor(() => expect(invite()).toBeNull())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('asks again when the system prompt is closed unanswered', async () => {
    vi.mocked(push.enablePush).mockImplementation(async () => 'not-granted')
    renderList()
    accept()

    expect(
      await screen.findByRole('button', { name: 'Activar notificaciones' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a failure after the grant shows a toast and can be retried', async () => {
    vi.mocked(push.enablePush).mockImplementation(async () => {
      permission = 'granted'
      throw new Error('network')
    })
    renderList()
    accept()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudieron activar las notificaciones',
    )
    expect(invite()).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    accept()
    expect(push.enablePush).toHaveBeenCalledTimes(2)
    await screen.findByRole('alert')
  })

  it('takes no second answer, leaves, and stays away after «Ahora no»', async () => {
    const { unmount } = renderList()
    fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }))
    expect(
      screen.queryByRole('button', { name: 'Activar notificaciones' }),
    ).toBeNull()
    await waitFor(() => expect(invite()).toBeNull())
    unmount()
    renderList()
    expect(invite()).toBeNull()
  })

  it('hands the focus to the title once the answer takes the card away', async () => {
    renderList()
    const no = screen.getByRole('button', { name: 'Ahora no' })
    no.focus()
    fireEvent.click(no)
    await waitFor(() => expect(invite()).toBeNull())
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it('leaves the focus where the user moved it while the card was going', async () => {
    renderList()
    fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }))
    const field = screen.getByPlaceholderText(/añadir producto/i)
    field.focus()
    await waitFor(() => expect(invite()).toBeNull())
    expect(field).toHaveFocus()
  })

  it('stays hidden without sharing intent', () => {
    localStorage.clear()
    renderList()
    expect(invite()).toBeNull()
  })

  it('stays hidden once permission was already answered', () => {
    permission = 'granted'
    renderList()
    expect(invite()).toBeNull()
  })

  it('makes way for the text typed in the bar', () => {
    renderList()
    const field = screen.getByPlaceholderText(/añadir producto/i)
    fireEvent.change(field, { target: { value: 'leche' } })
    expect(invite()).toBeNull()
    fireEvent.change(field, { target: { value: '' } })
    expect(invite()).toBeInTheDocument()
  })
})

describe('receipt-scanning consent gate', () => {
  function setConsent(
    consent: 'granted' | 'declined' | null,
    recordReceiptConsent = vi.fn(async () => undefined),
  ) {
    vi.mocked(AuthContext.useAuth).mockReturnValue({
      user: {
        id: 'u1',
        displayName: 'Alice',
        photoUrl: null,
        email: 'alice@example.com',
        features: [],
        receiptConsent: consent,
        classifyConsent: null,
      },
      getToken: mockGetToken,
      signIn: vi.fn(),
      signOut: vi.fn(),
      loading: false,
      isWaitlisted: false,
      recordReceiptConsent,
      recordClassifyConsent: vi.fn(),
    })
    return recordReceiptConsent
  }

  async function tapScanFromOptions() {
    fireEvent.click(screen.getByRole('button', { name: /abrir menú/i }))
    await screen.findByRole('dialog', { name: /Opciones de lista/i })
    fireEvent.click(screen.getByRole('button', { name: 'Escanear ticket' }))
  }

  it('asks for consent on the first scan attempt, before any source picker', async () => {
    setConsent(null)
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)
    await tapScanFromOptions()
    expect(
      await screen.findByRole('button', { name: 'Activar escaneo' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Tomar foto')).not.toBeInTheDocument()
  })

  it('records the grant and continues straight into the scan', async () => {
    const record = setConsent(null)
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)
    await tapScanFromOptions()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Activar escaneo' }),
    )
    expect(record).toHaveBeenCalledWith('granted')
    expect(await screen.findByText('Tomar foto')).toBeInTheDocument()
  })

  it('does not open the source picker when saving the grant fails', async () => {
    setConsent(
      null,
      vi.fn(async () => {
        throw new Error('network')
      }),
    )
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)
    await tapScanFromOptions()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Activar escaneo' }),
    )
    expect(
      await screen.findByText(
        'No se pudo guardar tu preferencia. Inténtalo de nuevo.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText('Tomar foto')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Activar escaneo' }),
    ).toBeInTheDocument()
  })

  it('re-shows the disclosure when consent was previously declined', async () => {
    setConsent('declined')
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)
    await tapScanFromOptions()
    expect(
      await screen.findByRole('button', { name: 'Activar escaneo' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Tomar foto')).not.toBeInTheDocument()
  })

  it('goes straight to the source picker when consent was already granted', async () => {
    setConsent('granted')
    render(<ListScreen listId="list1" listName="Test" listOwnerId="u1" />)
    await tapScanFromOptions()
    expect(await screen.findByText('Tomar foto')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Activar escaneo' }),
    ).not.toBeInTheDocument()
  })
})
