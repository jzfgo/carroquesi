import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as AuthContext from '../contexts/AuthContext'
import * as api from '../lib/api'
import { reportRequestOutcome } from '../lib/connectivity'
import { ArchivedScreen } from './ArchivedScreen'

vi.mock('../contexts/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('../lib/api')

const getToken = async () => 'token'

const list = (id: string, name: string, archived_at: string | null) => ({
  id,
  name,
  emoji: '🌿',
  owner_id: 'u1',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  item_count: 0,
  purchased_count: 0,
  cart_count: 0,
  members: [],
  is_default: false,
  archived_at,
})

const casa = list('casa', 'Casa', null)
const sierra = list('sierra', 'Sierra', '2026-09-01T10:00:00Z')
const cumple = list('cumple', 'Cumple', '2026-12-01T10:00:00Z')

function Elsewhere() {
  const { pathname, state } = useLocation()
  return (
    <p>
      {pathname} {JSON.stringify(state)}
    </p>
  )
}

function renderScreen() {
  render(
    <MemoryRouter initialEntries={['/archived']}>
      <Routes>
        <Route path="/archived" element={<ArchivedScreen />} />
        <Route path="*" element={<Elsewhere />} />
      </Routes>
    </MemoryRouter>,
  )
}

const serve = (...lists: ReturnType<typeof list>[]) =>
  vi.mocked(api.getLists).mockResolvedValue(lists)

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  act(() => reportRequestOutcome(true))
  const user = { id: 'u1', displayName: 'Alice' }
  vi.mocked(AuthContext.useAuth).mockReturnValue({ user, getToken } as never)
})

describe('ArchivedScreen', () => {
  it('shows only archived lists, the last archived first', async () => {
    serve(casa, sierra, cumple)
    renderScreen()
    await screen.findByText('Sierra')
    const names = screen
      .getAllByRole('button', { name: /^Desarchivar/ })
      .map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual(['Desarchivar Cumple', 'Desarchivar Sierra'])
    expect(screen.queryByText('Casa')).not.toBeInTheDocument()
  })

  it('opens a list from its row', async () => {
    serve(sierra)
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: 'Sierra' }))
    expect(screen.getByText(/^\/lists\/sierra/)).toBeInTheDocument()
  })

  it('unarchives a list, keeps the focus on the screen and can undo it', async () => {
    serve(sierra, cumple)
    renderScreen()
    const restore = await screen.findByRole('button', {
      name: 'Desarchivar Sierra',
    })
    serve({ ...sierra, archived_at: null }, cumple)
    fireEvent.click(restore)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Lista desarchivada',
    )
    expect(api.unarchiveList).toHaveBeenCalledWith(getToken, 'sierra')
    expect(screen.queryByText('Sierra')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Archivadas' })).toHaveFocus()

    serve(sierra, cumple)
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    expect(await screen.findByText('Sierra')).toBeInTheDocument()
    expect(api.archiveList).toHaveBeenCalledWith(getToken, 'sierra')
  })

  it('goes home with the notice after unarchiving the last one', async () => {
    serve(sierra)
    renderScreen()
    const restore = await screen.findByRole('button', { name: /^Desarchivar/ })
    serve({ ...sierra, archived_at: null })
    fireEvent.click(restore)
    expect(
      await screen.findByText(/"kind":"unarchived","listId":"sierra"/),
    ).toHaveTextContent(/^\/ /)
  })

  it('goes home when opened with nothing archived', async () => {
    serve(casa)
    renderScreen()
    expect(await screen.findByText('/ {"notice":null}')).toBeInTheDocument()
  })

  it('drops a slow read that a newer one overtook', async () => {
    serve(sierra, cumple)
    renderScreen()
    await screen.findByText('Sierra')
    let answerStale: (lists: unknown) => void = () => {}
    vi.mocked(api.getLists).mockImplementationOnce(
      () => new Promise((resolve) => (answerStale = resolve)),
    )
    serve(cumple)
    fireEvent.click(screen.getByRole('button', { name: 'Desarchivar Sierra' }))
    await waitFor(() =>
      expect(screen.queryByText('Sierra')).not.toBeInTheDocument(),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    await waitFor(() => expect(api.getLists).toHaveBeenCalledTimes(3))
    await act(async () => answerStale([sierra, cumple]))
    expect(screen.queryByText('Sierra')).not.toBeInTheDocument()
  })

  it('keeps the list and says so when the request fails', async () => {
    serve(sierra)
    vi.mocked(api.unarchiveList).mockRejectedValue(new Error('boom'))
    renderScreen()
    fireEvent.click(await screen.findByRole('button', { name: /^Desarchivar/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo desarchivar la lista',
    )
    expect(screen.getByText('Sierra')).toBeInTheDocument()
  })

  it('drops a list that is gone when unarchiving it fails', async () => {
    serve(sierra, cumple)
    vi.mocked(api.unarchiveList).mockRejectedValue(new Error('gone'))
    renderScreen()
    const restore = await screen.findByRole('button', {
      name: 'Desarchivar Sierra',
    })
    serve(cumple)
    fireEvent.click(restore)
    await waitFor(() =>
      expect(screen.queryByText('Sierra')).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No se pudo desarchivar la lista',
    )
    expect(screen.getByText('Cumple')).toBeInTheDocument()
  })

  it('sends nothing offline', async () => {
    serve(sierra)
    renderScreen()
    const restore = await screen.findByRole('button', { name: /^Desarchivar/ })
    act(() => reportRequestOutcome(false))
    fireEvent.click(restore)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No disponible sin conexión',
    )
    expect(api.unarchiveList).not.toHaveBeenCalled()
  })
})
