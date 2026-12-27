import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import * as reactRouter from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as AuthContext from '../contexts/AuthContext'
import * as FeatureFlagsContext from '../contexts/FeatureFlagsContext'
import * as usePWAInstallModule from '../hooks/usePWAInstall'
import * as api from '../lib/api'
import { reportRequestOutcome } from '../lib/connectivity'
import { DashboardScreen } from './DashboardScreen'

vi.mock('../contexts/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('../contexts/FeatureFlagsContext', () => ({
  useFeatureFlags: vi.fn(),
}))
vi.mock('../lib/firebase', () => ({
  getFirebaseAuth: vi.fn(() => ({ currentUser: null })),
  getMessagingIfSupported: vi.fn(() => Promise.resolve(null)),
}))
vi.mock('../lib/api')
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return {
    ...actual,
    useNavigate: vi.fn(),
    useLocation: vi.fn(),
  }
})
vi.mock('../hooks/usePWAInstall')

const mockGetToken = vi.fn(async () => 'token')
const mockSignOut = vi.fn(async () => undefined)
let mockNavigate: ReturnType<typeof vi.fn>

function arriveWith(state: unknown) {
  vi.mocked(reactRouter.useLocation).mockReturnValue({
    pathname: '/',
    search: '',
    hash: '',
    key: 'k',
    state,
  } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.removeItem('cqs_dashboard_cache_u1')
  localStorage.removeItem('list-order-u1')
  Object.defineProperty(navigator, 'onLine', {
    value: true,
    configurable: true,
    writable: true,
  })
  mockNavigate = vi.fn()
  vi.mocked(reactRouter.useNavigate).mockReturnValue(mockNavigate as never)
  arriveWith(null)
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
    signOut: mockSignOut,
    loading: false,
    isWaitlisted: false,
    recordReceiptConsent: vi.fn(),
    recordClassifyConsent: vi.fn(),
  })
  vi.mocked(api.createList).mockResolvedValue({
    id: 'l-new',
    name: 'Nueva',
    emoji: '🍎',
    owner_id: 'u1',
    created_at: '',
    updated_at: new Date(2026, 10, 19, 12).toISOString(),
    item_count: 0,
    purchased_count: 0,
    is_default: false,
  } as never)
  vi.mocked(FeatureFlagsContext.useFeatureFlags).mockReturnValue({
    isEnabled: () => false,
  })
  vi.mocked(usePWAInstallModule.usePWAInstall).mockReturnValue({
    isInstallable: false,
    isInstalled: false,
    isIOS: false,
    promptInstall: vi.fn(async () => undefined),
  })
})

const twoLists = [
  {
    id: 'l1',
    name: 'Mercado',
    emoji: '🛒',
    owner_id: 'u1',
    created_at: '',
    updated_at: new Date(2026, 10, 19, 12).toISOString(),
    item_count: 8,
    purchased_count: 3,
    cart_count: 3,
    members: [
      { user_id: 'u1', display_name: 'Alice' },
      { user_id: 'u2', display_name: 'Marta' },
    ],
    is_default: true,
  },
  {
    id: 'l2',
    name: 'Costco',
    emoji: '🏠',
    owner_id: 'u1',
    created_at: '',
    updated_at: new Date(2026, 9, 4, 12).toISOString(),
    item_count: 2,
    purchased_count: 0,
    cart_count: 0,
    members: [{ user_id: 'u1', display_name: 'Alice' }],
    is_default: false,
  },
]

describe('DashboardScreen', () => {
  it('shows loading spinner while fetching', () => {
    vi.mocked(api.getLists).mockReturnValue(new Promise(() => {}))
    render(<DashboardScreen />)
    expect(screen.getByRole('status')).toBeInTheDocument()
  })

  it('shows list cards after successful fetch', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => expect(screen.getByText('Mercado')).toBeInTheDocument())
    expect(screen.getByText('Costco')).toBeInTheDocument()
  })

  it('shows the date of the last activity on each row', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    const { container } = render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    const dates = container.querySelectorAll('.list-card__date')
    expect(Array.from(dates).map((d) => d.textContent)).toEqual([
      '19 nov',
      '4 oct',
    ])
  })

  it('shows neither the members nor the counts on a row', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    expect(screen.queryByText(/Marta/)).toBeNull()
    expect(screen.queryByText(/en el carro/)).toBeNull()
  })

  it('offers no list options on the home screen', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    expect(screen.queryByRole('button', { name: /opciones/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /emoji/i })).toBeNull()
  })

  it('titles the screen "Tus listas" instead of the app name', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tus listas' }),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('CarroQueSí')).toBeNull()
  })

  it('shows the 16c empty state when there are no lists', async () => {
    vi.mocked(api.getLists).mockResolvedValue([] as never)
    render(<DashboardScreen />)
    await waitFor(() =>
      expect(screen.getByText('Aún no tienes listas')).toBeInTheDocument(),
    )
    expect(
      screen.getByText('Empieza una y compártela en casa.'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Crear la primera lista' }),
    ).toBeInTheDocument()
  })

  it('shows error state when fetch fails', async () => {
    vi.mocked(api.getLists).mockRejectedValue(new Error('Network'))
    render(<DashboardScreen />)
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /reintentar/i }),
      ).toBeInTheDocument(),
    )
  })

  it('shows create-first-list prompt when no lists', async () => {
    vi.mocked(api.getLists).mockResolvedValue([] as never)
    render(<DashboardScreen />)
    await waitFor(() =>
      expect(screen.getByText(/primera lista/i)).toBeInTheDocument(),
    )
  })

  it('navigates to /lists/:id when a card is tapped', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    fireEvent.click(screen.getByText('Mercado'))
    expect(mockNavigate).toHaveBeenCalledWith('/lists/l1')
  })

  it('opens the settings sheet from the avatar and signs out from its footer', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }))
    expect(screen.getByRole('dialog', { name: 'Ajustes' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /salir de la cuenta/i }))
    expect(mockSignOut).toHaveBeenCalledOnce()
  })
})

describe('DashboardScreen — settings sheet wiring', () => {
  it('renders neither the install banner nor the inline notifications toggle', async () => {
    vi.mocked(FeatureFlagsContext.useFeatureFlags).mockReturnValue({
      isEnabled: (flag: string) => flag === 'push_notifications',
    })
    vi.mocked(usePWAInstallModule.usePWAInstall).mockReturnValue({
      isInstallable: true,
      isInstalled: false,
      isIOS: false,
      promptInstall: vi.fn(async () => undefined),
    })
    vi.stubGlobal('Notification', { permission: 'default' })
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /avisarme de cambios/i }),
    ).not.toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  it('"Contar algo al equipo" swaps to the feedback sheet with the email prefilled', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))

    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }))
    fireEvent.click(
      screen.getByRole('button', { name: /contar algo al equipo/i }),
    )

    expect(screen.queryByRole('dialog', { name: 'Ajustes' })).toBeNull()
    expect(
      screen.getByRole('dialog', { name: /enviar feedback/i }),
    ).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Email opcional' })).toHaveValue(
      'alice@example.com',
    )
  })

  it('submits feedback and shows success toast', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    vi.mocked(api.submitFeedback).mockResolvedValue({
      id: 'fb-1',
      created_at: '2026-05-31T10:00:00',
    } as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))

    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }))
    fireEvent.click(
      screen.getByRole('button', { name: /contar algo al equipo/i }),
    )
    fireEvent.change(screen.getByLabelText(/mensaje/i), {
      target: { value: 'Great app' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^enviar$/i }))

    await waitFor(() =>
      expect(api.submitFeedback).toHaveBeenCalledWith(mockGetToken, {
        message: 'Great app',
        email: 'alice@example.com',
        source: 'manual',
      }),
    )
    expect(
      screen.queryByRole('dialog', { name: /enviar feedback/i }),
    ).not.toBeInTheDocument()
    expect(screen.getByText(/feedback enviado/i)).toBeInTheDocument()
  })

  it('keeps feedback sheet open and shows failure toast when submit fails', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    vi.mocked(api.submitFeedback).mockRejectedValue(new Error('Network'))
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))

    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }))
    fireEvent.click(
      screen.getByRole('button', { name: /contar algo al equipo/i }),
    )
    fireEvent.change(screen.getByLabelText(/mensaje/i), {
      target: { value: 'Great app' },
    })
    fireEvent.click(screen.getByRole('button', { name: /^enviar$/i }))

    await waitFor(() =>
      expect(
        screen.getByText(/no se pudo enviar el feedback/i),
      ).toBeInTheDocument(),
    )
    expect(
      screen.getByRole('dialog', { name: /enviar feedback/i }),
    ).toBeInTheDocument()
  })

  it('sheet toasts (e.g. a consent that fails to save) surface through the dashboard toast', async () => {
    vi.mocked(FeatureFlagsContext.useFeatureFlags).mockReturnValue({
      isEnabled: (flag: string) => flag === 'ai_receipt_scanning',
    })
    const auth = AuthContext.useAuth()
    vi.mocked(AuthContext.useAuth).mockReturnValue({
      ...auth,
      user: auth.user && { ...auth.user, receiptConsent: 'granted' },
      recordReceiptConsent: vi.fn(() => Promise.reject(new Error('boom'))),
    })
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }))
    fireEvent.click(
      screen.getByRole('switch', { name: /leer tickets con ia/i }),
    )
    expect(
      await screen.findByText(
        'No se pudo guardar tu preferencia. Inténtalo de nuevo.',
      ),
    ).toBeInTheDocument()
  })
})

describe('DashboardScreen — offline', () => {
  it('shows cached lists on network error instead of error state', async () => {
    const cached = [twoLists[0]]
    localStorage.setItem('cqs_dashboard_cache_u1', JSON.stringify(cached))
    vi.mocked(api.getLists).mockRejectedValue(new TypeError('Failed to fetch'))

    render(<DashboardScreen />)
    await waitFor(() => expect(screen.getByText('Mercado')).toBeInTheDocument())
    expect(
      screen.queryByText('No se pudieron cargar tus listas'),
    ).not.toBeInTheDocument()

    localStorage.removeItem('cqs_dashboard_cache_u1')
  })

  it('saves fetched lists to cache', async () => {
    localStorage.removeItem('cqs_dashboard_cache_u1')
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)

    render(<DashboardScreen />)
    await waitFor(() => expect(screen.getByText('Mercado')).toBeInTheDocument())

    const raw = localStorage.getItem('cqs_dashboard_cache_u1')
    expect(raw).not.toBeNull()
    localStorage.removeItem('cqs_dashboard_cache_u1')
  })

  it('an offline create keeps the sheet open with the typed name', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    openCreateSheetWith('Costco')

    act(() => reportRequestOutcome(false))
    fireEvent.click(screen.getByRole('button', { name: 'Crear lista' }))

    expect(
      await screen.findByText('No disponible sin conexión'),
    ).toBeInTheDocument()
    expect(vi.mocked(api.createList)).not.toHaveBeenCalled()
    expect(
      screen.getByRole('dialog', { name: 'Nueva lista' }),
    ).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Nombre de la lista')).toHaveValue(
      'Costco',
    )

    act(() => reportRequestOutcome(true))
  })
})

describe('DashboardScreen — create list', () => {
  it('creates with a key and closes the sheet', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    openCreateSheetWith('Costco')
    fireEvent.click(screen.getByRole('button', { name: 'Crear lista' }))

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Nueva lista' }),
      ).not.toBeInTheDocument(),
    )
    expect(vi.mocked(api.createList)).toHaveBeenCalledWith(
      mockGetToken,
      { name: 'Costco', emoji: expect.any(String) },
      expect.stringMatching(/^[0-9a-f]{32}$/),
    )
  })

  it('a failed create says it could not confirm, and keeps the name', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    vi.mocked(api.createList).mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    )
    render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    openCreateSheetWith('Costco')
    fireEvent.click(screen.getByRole('button', { name: 'Crear lista' }))

    expect(
      await screen.findByText('No se pudo confirmar si se creó la lista'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('dialog', { name: 'Nueva lista' }),
    ).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Nombre de la lista')).toHaveValue(
      'Costco',
    )
  })
})

function openCreateSheetWith(name: string) {
  fireEvent.click(screen.getByRole('button', { name: /nueva lista/i }))
  fireEvent.change(screen.getByPlaceholderText('Nombre de la lista'), {
    target: { value: name },
  })
}

function stubSortableRects(container: HTMLElement) {
  const cards = Array.from(container.querySelectorAll('.list-card'))
  cards.forEach((card, index) => {
    const top = index * 52
    const rect = {
      x: 0,
      y: top,
      top,
      bottom: top + 52,
      left: 0,
      right: 320,
      width: 320,
      height: 52,
      toJSON: () => ({}),
    }
    vi.spyOn(card.parentElement!, 'getBoundingClientRect').mockReturnValue(rect)
  })
}

function rowNames(container: HTMLElement) {
  return Array.from(container.querySelectorAll('.list-card__name')).map(
    (el) => el.textContent,
  )
}

describe('DashboardScreen — drag to reorder', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reorders lists on touch hold and drag even when pointerdown fires first', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    const { container } = render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    stubSortableRects(container)

    const firstCard = container.querySelectorAll('.list-card')[0]
    vi.useFakeTimers()
    try {
      fireEvent.pointerDown(firstCard, {
        isPrimary: true,
        button: 0,
        clientX: 100,
        clientY: 26,
      })
      fireEvent.touchStart(firstCard, {
        touches: [{ clientX: 100, clientY: 26 }],
      })

      act(() => {
        vi.advanceTimersByTime(260)
      })
      expect(firstCard).toHaveClass('list-card--dragging')

      const moveEvent = createEvent.touchMove(firstCard, {
        touches: [{ clientX: 100, clientY: 80 }],
      })
      fireEvent(firstCard, moveEvent)
      expect(moveEvent.defaultPrevented).toBe(true)

      fireEvent.touchEnd(firstCard, {
        changedTouches: [{ clientX: 100, clientY: 80 }],
      })
      act(() => {
        vi.advanceTimersByTime(50)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(rowNames(container)).toEqual(['Costco', 'Mercado'])
    expect(localStorage.getItem('list-order-u1')).toBe(
      JSON.stringify(['l2', 'l1']),
    )
  })

  it('cancels touch drag on immediate swipe so vertical scroll stays unobstructed', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    const { container } = render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    stubSortableRects(container)

    const firstCard = container.querySelectorAll('.list-card')[0]
    vi.useFakeTimers()
    try {
      fireEvent.touchStart(firstCard, {
        touches: [{ clientX: 100, clientY: 26 }],
      })

      const swipeEvent = createEvent.touchMove(firstCard, {
        touches: [{ clientX: 100, clientY: 46 }],
      })
      fireEvent(firstCard, swipeEvent)
      expect(swipeEvent.defaultPrevented).toBe(false)

      act(() => {
        vi.advanceTimersByTime(260)
      })
      expect(firstCard).not.toHaveClass('list-card--dragging')

      fireEvent.touchEnd(firstCard, {
        changedTouches: [{ clientX: 100, clientY: 80 }],
      })
      act(() => {
        vi.advanceTimersByTime(50)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(rowNames(container)).toEqual(['Mercado', 'Costco'])
    expect(localStorage.getItem('list-order-u1')).toBeNull()
  })

  it('reorders lists by mouse drag on desktop', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    const { container } = render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    stubSortableRects(container)

    const firstCard = container.querySelectorAll('.list-card')[0]
    vi.useFakeTimers()
    try {
      fireEvent.mouseDown(firstCard, { button: 0, clientX: 100, clientY: 26 })
      fireEvent.mouseMove(document, { clientX: 100, clientY: 36 })
      expect(firstCard).toHaveClass('list-card--dragging')
      fireEvent.mouseMove(document, { clientX: 100, clientY: 80 })
      fireEvent.mouseUp(document, { clientX: 100, clientY: 80 })
      act(() => {
        vi.advanceTimersByTime(50)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(rowNames(container)).toEqual(['Costco', 'Mercado'])
    expect(localStorage.getItem('list-order-u1')).toBe(
      JSON.stringify(['l2', 'l1']),
    )
  })

  it('navigates to the list on a short touch tap', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    const { container } = render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))

    const firstCard = container.querySelectorAll('.list-card')[0]
    vi.useFakeTimers()
    try {
      fireEvent.touchStart(firstCard, {
        touches: [{ clientX: 100, clientY: 26 }],
      })
      act(() => {
        vi.advanceTimersByTime(100)
      })
      fireEvent.touchEnd(firstCard, {
        changedTouches: [{ clientX: 100, clientY: 26 }],
      })
      fireEvent.click(firstCard)
      act(() => {
        vi.advanceTimersByTime(50)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(mockNavigate).toHaveBeenCalledWith('/lists/l1')
  })

  it('suppresses navigation when a touch hold activates drag', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    const { container } = render(<DashboardScreen />)
    await waitFor(() => screen.getByText('Mercado'))
    stubSortableRects(container)

    const firstCard = container.querySelectorAll('.list-card')[0]
    vi.useFakeTimers()
    try {
      fireEvent.touchStart(firstCard, {
        touches: [{ clientX: 100, clientY: 26 }],
      })
      act(() => {
        vi.advanceTimersByTime(260)
      })
      expect(firstCard).toHaveClass('list-card--dragging')
      fireEvent.touchEnd(firstCard, {
        changedTouches: [{ clientX: 100, clientY: 26 }],
      })
      fireEvent.click(firstCard)
      act(() => {
        vi.advanceTimersByTime(50)
      })
    } finally {
      vi.useRealTimers()
    }

    expect(mockNavigate).not.toHaveBeenCalled()
  })
})

describe('archived lists', () => {
  const archived = {
    ...twoLists[1],
    id: 'l3',
    name: 'Sierra',
    archived_at: '2026-12-01T10:00:00Z',
  }

  it('leaves archived lists out and links to them with their count', async () => {
    vi.mocked(api.getLists).mockResolvedValue([...twoLists, archived] as never)
    render(<DashboardScreen />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Archivadas, 1' }),
    )
    expect(screen.queryByText('Sierra')).not.toBeInTheDocument()
    expect(mockNavigate).toHaveBeenCalledWith('/archived')
  })

  it('offers no link when nothing is archived', async () => {
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    await screen.findByText('Mercado')
    expect(screen.queryByText('Archivadas')).not.toBeInTheDocument()
  })

  it('says there are no active lists when all are archived', async () => {
    vi.mocked(api.getLists).mockResolvedValue([archived] as never)
    render(<DashboardScreen />)
    expect(
      await screen.findByText('No tienes listas activas'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Aún no tienes listas')).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Nueva lista' }),
    ).toBeInTheDocument()
  })

  it('undoes an archive, gives the default back and forgets the notice', async () => {
    arriveWith({ notice: { kind: 'archived', listId: 'l3', wasDefault: true } })
    vi.mocked(api.getLists).mockResolvedValue([...twoLists, archived] as never)
    render(<DashboardScreen />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Lista archivada',
    )
    expect(mockNavigate).toHaveBeenCalledWith('/', {
      replace: true,
      state: null,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    await waitFor(() =>
      expect(api.setDefaultList).toHaveBeenCalledWith(mockGetToken, 'l3'),
    )
    expect(api.unarchiveList).toHaveBeenCalledWith(mockGetToken, 'l3')
    await waitFor(() => expect(api.getLists).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('undoing the archive of a list that was not the default marks nothing', async () => {
    arriveWith({
      notice: { kind: 'archived', listId: 'l3', wasDefault: false },
    })
    vi.mocked(api.getLists).mockResolvedValue([...twoLists, archived] as never)
    render(<DashboardScreen />)
    fireEvent.click(await screen.findByRole('button', { name: 'Deshacer' }))
    await waitFor(() => expect(api.getLists).toHaveBeenCalledTimes(2))
    expect(api.setDefaultList).not.toHaveBeenCalled()
  })

  it('undoes an unarchive by archiving again', async () => {
    arriveWith({ notice: { kind: 'unarchived', listId: 'l2' } })
    vi.mocked(api.getLists).mockResolvedValue(twoLists as never)
    render(<DashboardScreen />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Lista desarchivada',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    await waitFor(() =>
      expect(api.archiveList).toHaveBeenCalledWith(mockGetToken, 'l2'),
    )
    expect(api.unarchiveList).not.toHaveBeenCalled()
  })

  it('says so when the undo fails', async () => {
    arriveWith({ notice: { kind: 'archived', listId: 'l3', wasDefault: true } })
    vi.mocked(api.getLists).mockResolvedValue([...twoLists, archived] as never)
    vi.mocked(api.unarchiveList).mockRejectedValue(new Error('boom'))
    render(<DashboardScreen />)
    fireEvent.click(await screen.findByRole('button', { name: 'Deshacer' }))
    expect(
      await screen.findByText('No se pudo desarchivar la lista'),
    ).toBeInTheDocument()
    expect(api.setDefaultList).not.toHaveBeenCalled()
  })
})
