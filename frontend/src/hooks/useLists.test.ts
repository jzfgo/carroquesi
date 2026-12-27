import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import * as AuthContext from '../contexts/AuthContext'
import * as api from '../lib/api'
import { useLists } from './useLists'

vi.mock('../contexts/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('../lib/api')

const list = (id: string, archived_at: string | null = null) => ({
  id,
  archived_at,
})

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  const auth = { user: { id: 'u1' }, getToken: async () => 'token' }
  vi.mocked(AuthContext.useAuth).mockReturnValue(auth as never)
})

const ids = (lists: { id: string }[] | null) => lists?.map((l) => l.id)

it('an archived list keeps its place in the saved order', async () => {
  vi.mocked(api.getLists).mockResolvedValue([
    list('a'),
    list('b', '2026-12-01T10:00:00Z'),
    list('c'),
  ])
  const first = renderHook(() => useLists())
  await waitFor(() => expect(first.result.current.settled).toBe(true))
  act(() => first.result.current.reorder((lists) => [...lists].reverse()))
  first.unmount()

  vi.mocked(api.getLists).mockResolvedValue([list('b'), list('a'), list('c')])
  const second = renderHook(() => useLists())
  await waitFor(() => expect(second.result.current.settled).toBe(true))
  expect(ids(second.result.current.lists)).toEqual(['c', 'b', 'a'])
})

it('a read that fails after a newer one landed reports no error', async () => {
  let failOld: (err: Error) => void = () => {}
  vi.mocked(api.getLists)
    .mockImplementationOnce(
      () => new Promise((_resolve, reject) => (failOld = reject)),
    )
    .mockResolvedValueOnce([list('a')])
  const { result } = renderHook(() => useLists())
  await act(() => result.current.refetch())
  await act(async () => failOld(new Error('late')))
  expect(result.current.fetchError).toBe(false)
  expect(ids(result.current.lists)).toEqual(['a'])
})
