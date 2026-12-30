import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as AuthContext from '../contexts/AuthContext'
import * as api from '../lib/api'
import { reportRequestOutcome } from '../lib/connectivity'
import { saveDashboardCache } from '../lib/dashboardCache'
import * as listStore from '../lib/listStore'
import type { ApiList } from '../types'
import { ListRoute } from './ListRoute'

vi.mock('../lib/listStore')

type ListGone = (listId: string, reason: 'forbidden') => void
const listGoneCallbacks: ListGone[] = []

vi.mock('../contexts/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof api>()
  return { ...actual, getList: vi.fn() }
})
vi.mock('./ListScreen', () => ({
  ListScreen: ({
    listId,
    listName,
    isDefault,
    onBack,
    onRename,
    onArchived,
    onUnarchived,
    onListGone,
  }: {
    listId: string
    listName: string
    isDefault: boolean
    onBack: () => void
    onRename: (newName: string) => void
    onArchived: (wasDefault: boolean) => void
    onUnarchived: () => void
    onListGone: ListGone
  }) => {
    listGoneCallbacks.push(onListGone)
    return (
      <div>
        <p>
          ListScreen:{listId}:{listName}
          {isDefault && ':default'}
        </p>
        <button onClick={onBack}>back</button>
        <button onClick={() => onRename('Súper')}>rename</button>
        <button onClick={() => onArchived(true)}>archive</button>
        <button onClick={onUnarchived}>unarchive</button>
        <button onClick={() => onListGone(listId, 'forbidden')}>gone</button>
      </div>
    )
  },
}))

import * as reactRouter from 'react-router-dom'
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return {
    ...actual,
    useParams: vi.fn(),
    useNavigate: vi.fn(),
  }
})

const mockGetToken = vi.fn(async () => 'token')
let mockNavigate: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  reportRequestOutcome(true)
  vi.mocked(listStore.loadListHeader).mockResolvedValue(null)
  mockNavigate = vi.fn()
  vi.mocked(reactRouter.useNavigate).mockReturnValue(mockNavigate as never)
  vi.mocked(reactRouter.useParams).mockReturnValue({ id: 'l1' })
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
})

const listData = {
  id: 'l1',
  name: 'Mercado',
  emoji: '🛒',
  owner_id: 'u1',
  created_at: '',
  updated_at: '',
  item_count: 3,
  purchased_count: 1,
  is_default: false,
}

describe('ListRoute', () => {
  it('shows a loading spinner while fetching', () => {
    vi.mocked(api.getList).mockReturnValue(new Promise(() => {}))
    render(<ListRoute />)
    expect(
      screen.getByRole('status', { name: /cargando/i }),
    ).toBeInTheDocument()
  })

  it('renders ListScreen with list data on success', async () => {
    vi.mocked(api.getList).mockResolvedValue(listData)
    render(<ListRoute />)
    await waitFor(() =>
      expect(screen.getByText('ListScreen:l1:Mercado')).toBeInTheDocument(),
    )
  })

  it('archiving goes home and carries the notice there', async () => {
    vi.mocked(api.getList).mockResolvedValue(listData)
    render(<ListRoute />)
    fireEvent.click(await screen.findByRole('button', { name: 'archive' }))
    expect(mockNavigate).toHaveBeenCalledWith('/', {
      replace: true,
      state: { notice: { kind: 'archived', listId: 'l1', wasDefault: true } },
    })
  })

  it('goes back to «Archivadas» from an archived list, and home once unarchived', async () => {
    vi.mocked(api.getList).mockResolvedValue({
      ...listData,
      archived_at: '2026-12-01T10:00:00Z',
    })
    render(<ListRoute />)
    fireEvent.click(await screen.findByRole('button', { name: 'back' }))
    expect(mockNavigate).toHaveBeenLastCalledWith('/archived')
    fireEvent.click(screen.getByRole('button', { name: 'unarchive' }))
    fireEvent.click(screen.getByRole('button', { name: 'back' }))
    expect(mockNavigate).toHaveBeenLastCalledWith('/')
  })

  it('deletes the copy of a list lost while it was open', async () => {
    vi.mocked(api.getList).mockResolvedValue(listData)
    render(<ListRoute />)
    const gone = await screen.findByRole('button', { name: 'gone' })
    expect(listStore.deleteListCopy).not.toHaveBeenCalled()
    fireEvent.click(gone)
    expect(
      screen.getByText('No tienes acceso a esta lista.'),
    ).toBeInTheDocument()
    expect(listStore.deleteListCopy).toHaveBeenCalledWith('l1')
  })

  it('keeps list A open, and loses A only, while a push tap loads list B', async () => {
    vi.mocked(api.getList).mockResolvedValueOnce(listData)
    const { rerender } = render(<ListRoute />)
    await screen.findByText('ListScreen:l1:Mercado')
    listGoneCallbacks.length = 0

    let landB!: (list: typeof listData) => void
    vi.mocked(api.getList).mockReturnValueOnce(
      new Promise((resolve) => (landB = resolve)),
    )
    rerender(<ListRoute />)
    vi.mocked(reactRouter.useParams).mockReturnValue({ id: 'l2' })
    rerender(<ListRoute />)
    expect(new Set(listGoneCallbacks).size).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'gone' }))
    expect(vi.mocked(listStore.deleteListCopy).mock.calls).toEqual([['l1']])

    await act(async () => landB({ ...listData, id: 'l2', name: 'Fiesta' }))
    expect(screen.getByText('ListScreen:l2:Fiesta')).toBeInTheDocument()
  })

  it('shows not-found error on 404', async () => {
    vi.mocked(api.getList).mockRejectedValue(new api.ApiError(404, 'Not found'))
    render(<ListRoute />)
    await waitFor(() =>
      expect(screen.getByText('Lista no encontrada.')).toBeInTheDocument(),
    )
    expect(listStore.deleteListCopy).toHaveBeenCalledWith('l1')
  })

  it('shows forbidden error on 403', async () => {
    vi.mocked(api.getList).mockRejectedValue(new api.ApiError(403, 'Forbidden'))
    render(<ListRoute />)
    await waitFor(() =>
      expect(
        screen.getByText('No tienes acceso a esta lista.'),
      ).toBeInTheDocument(),
    )
  })

  it('blames the connection, not the load, when fetch never reached the server', async () => {
    vi.mocked(api.getList).mockRejectedValue(new TypeError('Failed to fetch'))
    render(<ListRoute />)
    await waitFor(() =>
      expect(screen.getByText(/Sin conexión/)).toBeInTheDocument(),
    )
    expect(
      screen.queryByText('Error al cargar la lista.'),
    ).not.toBeInTheDocument()
  })

  it('shows generic error on unknown failure', async () => {
    vi.mocked(api.getList).mockRejectedValue(new Error('Network error'))
    render(<ListRoute />)
    await waitFor(() =>
      expect(screen.getByText('Error al cargar la lista.')).toBeInTheDocument(),
    )
  })

  it('navigates to / when "Volver al inicio" is clicked on error', async () => {
    vi.mocked(api.getList).mockRejectedValue(new api.ApiError(404, 'Not found'))
    render(<ListRoute />)
    await waitFor(() =>
      screen.getByRole('button', { name: /volver al inicio/i }),
    )
    fireEvent.click(screen.getByRole('button', { name: /volver al inicio/i }))
    expect(mockNavigate).toHaveBeenCalledWith('/')
  })
})

describe('ListRoute, with a copy of the list on the device', () => {
  const OFFLINE = new TypeError('Failed to fetch')

  const storeCopy = (name = 'Mercado') =>
    vi.mocked(listStore.loadListHeader).mockImplementation(async (id) => ({
      id,
      name: id === 'l1' ? name : 'Fiesta',
      emoji: '🛒',
      owner_id: 'u1',
    }))

  const goOffline = () =>
    vi.mocked(api.getList).mockImplementation(async () => {
      reportRequestOutcome(false)
      throw OFFLINE
    })

  it('opens it with no connection', async () => {
    storeCopy()
    goOffline()
    render(<ListRoute />)
    expect(await screen.findByText('ListScreen:l1:Mercado')).toBeInTheDocument()
    await act(async () => {})
    expect(screen.queryByText(/Sin conexión/)).not.toBeInTheDocument()
  })

  it('knows from the dashboard what the copy does not hold', async () => {
    storeCopy()
    goOffline()
    const other = { ...listData, id: 'l2', archived_at: null }
    const mine = { ...listData, is_default: true, archived_at: '2026-12-01' }
    saveDashboardCache('u1', [other, mine] as ApiList[])
    render(<ListRoute />)
    await screen.findByText('ListScreen:l1:Mercado:default')
    fireEvent.click(screen.getByRole('button', { name: 'back' }))
    expect(mockNavigate).toHaveBeenCalledWith('/archived')
  })

  it('opens it before the server answers, then takes the answer', async () => {
    storeCopy('Nombre viejo')
    let land!: (list: typeof listData) => void
    vi.mocked(api.getList).mockReturnValue(
      new Promise((resolve) => (land = resolve)),
    )
    render(<ListRoute />)
    await screen.findByText('ListScreen:l1:Nombre viejo')
    await act(async () => land(listData))
    expect(screen.getByText('ListScreen:l1:Mercado')).toBeInTheDocument()
  })

  it('a copy that loads late never replaces the answer of the server', async () => {
    let load!: () => void
    storeCopy('Nombre viejo')
    const header = await listStore.loadListHeader('l1')
    vi.mocked(listStore.loadListHeader).mockReturnValue(
      new Promise((resolve) => (load = () => resolve(header))),
    )
    vi.mocked(api.getList).mockResolvedValue(listData)
    render(<ListRoute />)
    await screen.findByText('ListScreen:l1:Mercado')
    await act(async () => load())
    expect(screen.getByText('ListScreen:l1:Mercado')).toBeInTheDocument()
  })

  it.each([
    [404, 'Lista no encontrada.'],
    [403, 'No tienes acceso a esta lista.'],
  ])('a %i still closes it and deletes the copy', async (status, message) => {
    storeCopy()
    vi.mocked(api.getList).mockRejectedValue(new api.ApiError(status, 'gone'))
    render(<ListRoute />)
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(listStore.deleteListCopy).toHaveBeenCalledWith('l1')
  })

  it('asks again when the signal is back, and only until the server answers', async () => {
    storeCopy()
    goOffline()
    render(<ListRoute />)
    await screen.findByText('ListScreen:l1:Mercado')
    await waitFor(() => expect(api.getList).toHaveBeenCalledTimes(2))

    vi.mocked(api.getList).mockResolvedValue({ ...listData, is_default: true })
    act(() => reportRequestOutcome(true))
    await screen.findByText('ListScreen:l1:Mercado:default')
    expect(api.getList).toHaveBeenCalledTimes(3)

    act(() => reportRequestOutcome(false))
    act(() => reportRequestOutcome(true))
    await act(async () => {})
    expect(api.getList).toHaveBeenCalledTimes(3)
  })

  it('with no copy, opens by itself once the signal is back', async () => {
    goOffline()
    render(<ListRoute />)
    await screen.findByText(/Sin conexión/)
    vi.mocked(api.getList).mockResolvedValue(listData)
    act(() => reportRequestOutcome(true))
    expect(await screen.findByText('ListScreen:l1:Mercado')).toBeInTheDocument()
  })

  it('an answer older than a rename does not bring the old name back', async () => {
    storeCopy('Nombre viejo')
    const land: ((list: typeof listData) => void)[] = []
    vi.mocked(api.getList).mockImplementation(
      () => new Promise((resolve) => land.push(resolve)),
    )
    render(<ListRoute />)
    await screen.findByText('ListScreen:l1:Nombre viejo')
    fireEvent.click(screen.getByRole('button', { name: 'rename' }))
    await act(async () => land[0]({ ...listData, name: 'Nombre viejo' }))
    expect(screen.getByText('ListScreen:l1:Súper')).toBeInTheDocument()
    expect(land).toHaveLength(2)
    await act(async () =>
      land[1]({ ...listData, name: 'Súper', is_default: true }),
    )
    expect(screen.getByText('ListScreen:l1:Súper:default')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'rename' }))
    await act(async () => {})
    expect(land).toHaveLength(2)
  })

  describe('back to list A while list B is not answered', () => {
    let navigate: ReturnType<typeof reactRouter.useNavigate>

    async function openThenTapPush() {
      const actual =
        await vi.importActual<typeof import('react-router-dom')>(
          'react-router-dom',
        )
      vi.mocked(reactRouter.useParams).mockImplementation(actual.useParams)
      vi.mocked(reactRouter.useNavigate).mockImplementation(actual.useNavigate)
      function Navigator() {
        navigate = actual.useNavigate()
        return null
      }
      vi.mocked(api.getList).mockResolvedValueOnce(listData)
      render(
        <actual.MemoryRouter initialEntries={['/lists/l1']}>
          <Navigator />
          <actual.Routes>
            <actual.Route path="/lists/:id" element={<ListRoute />} />
          </actual.Routes>
        </actual.MemoryRouter>,
      )
      await screen.findByText('ListScreen:l1:Mercado')
      await act(async () => navigate('/lists/l2'))
    }

    it('shows A again', async () => {
      storeCopy()
      vi.mocked(api.getList).mockReturnValue(new Promise(() => {}))
      await openThenTapPush()
      expect(screen.getByText('ListScreen:l2:Fiesta')).toBeInTheDocument()
      await act(async () => navigate(-1))
      expect(screen.getByText('ListScreen:l1:Mercado')).toBeInTheDocument()
    })

    it('shows A again with no connection', async () => {
      storeCopy()
      goOffline()
      await openThenTapPush()
      expect(screen.getByText('ListScreen:l2:Fiesta')).toBeInTheDocument()
      await act(async () => navigate(-1))
      expect(screen.getByText('ListScreen:l1:Mercado')).toBeInTheDocument()
    })

    it('shows the error, not list B, when A has no copy', async () => {
      storeCopy()
      goOffline()
      await openThenTapPush()
      vi.mocked(listStore.loadListHeader).mockResolvedValue(null)
      await act(async () => navigate(-1))
      expect(screen.getByText(/Sin conexión/)).toBeInTheDocument()
      expect(screen.queryByText(/ListScreen/)).not.toBeInTheDocument()
    })
  })
})
