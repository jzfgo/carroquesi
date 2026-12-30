import { act, render, screen, waitFor } from '@testing-library/react'
import 'fake-indexeddb/auto'
import type { User as FirebaseUser } from 'firebase/auth'
import * as FirebaseAuth from 'firebase/auth'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLists } from '../hooks/useLists'
import * as Api from '../lib/api'
import { loadDashboardCache } from '../lib/dashboardCache'
import { applyChanges } from '../lib/listCopy'
import { listCopyWriter, loadListCopy } from '../lib/listStore'
import { AuthProvider, useAuth } from './AuthContext'

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: vi.fn(),
  getIdToken: vi.fn(async () => 'token'),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
  GoogleAuthProvider: vi.fn(),
}))

vi.mock('../lib/environment', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  DEV_USER_ID: undefined,
}))

vi.mock('../lib/firebase', () => ({
  getFirebaseAuth: vi.fn(() => ({})),
}))

vi.mock('../lib/push', () => ({
  syncPushToken: vi.fn(async () => undefined),
  disablePush: vi.fn(async () => undefined),
}))

vi.mock('../lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof Api>()),
  syncUser: vi.fn(),
  getLists: vi.fn(),
  setClassifyConsent: vi.fn(async () => undefined),
}))

const ALICE = { uid: 'fb-alice' } as FirebaseUser
const SYNCED = {
  id: 'u1',
  display_name: 'Alice',
  photo_url: null,
  email: 'alice@example.com',
  features: [],
  receipt_consent: null,
  classify_consent: null,
}

let emitAuth: (user: FirebaseUser | null) => void

function Probe() {
  const { user, loading, isWaitlisted } = useAuth()
  if (loading) return <p>loading</p>
  if (isWaitlisted) return <p>waitlisted</p>
  return <p>{user ? `user:${user.displayName}` : 'no-user'}</p>
}

function renderSignedIn(fbUser: FirebaseUser = ALICE) {
  const view = render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  )
  act(() => emitAuth(fbUser))
  return view
}

beforeEach(() => {
  localStorage.clear()
  vi.mocked(FirebaseAuth.onAuthStateChanged).mockImplementation(((
    _auth: unknown,
    cb: (user: FirebaseUser | null) => void,
  ) => {
    emitAuth = cb
    return () => undefined
  }) as typeof FirebaseAuth.onAuthStateChanged)
  vi.mocked(FirebaseAuth.getIdToken).mockResolvedValue('token')
})

afterEach(() => {
  vi.useRealTimers()
})

describe('AuthProvider', () => {
  it('paints the last confirmed profile when a cold start cannot reach the server', async () => {
    vi.mocked(Api.syncUser).mockResolvedValueOnce(SYNCED)
    const first = renderSignedIn()
    await screen.findByText('user:Alice')
    first.unmount()

    vi.mocked(Api.syncUser).mockRejectedValue(new TypeError('Failed to fetch'))
    renderSignedIn()

    expect(await screen.findByText('user:Alice')).toBeInTheDocument()
    expect(screen.queryByText('waitlisted')).not.toBeInTheDocument()
    expect(screen.queryByText('no-user')).not.toBeInTheDocument()
  })

  it('keeps loading rather than dropping to signed-out when offline with no cached profile', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.mocked(Api.syncUser).mockRejectedValue(new TypeError('Failed to fetch'))
    renderSignedIn()

    await waitFor(() => expect(Api.syncUser).toHaveBeenCalledTimes(1))
    await act(() => vi.advanceTimersByTimeAsync(5000))
    await waitFor(() => expect(Api.syncUser).toHaveBeenCalledTimes(2))
    expect(screen.getByText('loading')).toBeInTheDocument()
  })

  it('retries the sync and lets the user in once the server answers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const syncUser = vi.mocked(Api.syncUser)
    syncUser.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    syncUser.mockResolvedValueOnce(SYNCED)
    renderSignedIn()

    await waitFor(() => expect(syncUser).toHaveBeenCalledTimes(1))
    await act(() => vi.advanceTimersByTimeAsync(5000))

    expect(await screen.findByText('user:Alice')).toBeInTheDocument()
  })

  it('stops retrying once unmounted, even if a sync was in flight', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let fail!: (err: unknown) => void
    vi.mocked(Api.syncUser).mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject
      }),
    )
    const view = renderSignedIn()
    await waitFor(() => expect(Api.syncUser).toHaveBeenCalledTimes(1))

    view.unmount()
    await act(async () => fail(new TypeError('Failed to fetch')))
    await act(() => vi.advanceTimersByTimeAsync(5000))

    expect(Api.syncUser).toHaveBeenCalledTimes(1)
  })

  it('ignores a cached profile that belongs to another account', async () => {
    vi.mocked(Api.syncUser).mockResolvedValueOnce(SYNCED)
    renderSignedIn()
    await screen.findByText('user:Alice')

    vi.mocked(Api.syncUser).mockRejectedValue(new TypeError('Failed to fetch'))
    act(() => emitAuth({ uid: 'fb-bob' } as FirebaseUser))

    await waitFor(() => expect(Api.syncUser).toHaveBeenCalledTimes(2))
    expect(screen.getByText('loading')).toBeInTheDocument()
  })

  it('still shows the waitlist when the server says so', async () => {
    vi.mocked(Api.syncUser).mockRejectedValue(
      new Api.ApiError(403, JSON.stringify({ detail: 'waitlist' })),
    )
    renderSignedIn()

    expect(await screen.findByText('waitlisted')).toBeInTheDocument()
  })

  it('drops the cached profile when the server refuses the user', async () => {
    vi.mocked(Api.syncUser).mockResolvedValueOnce(SYNCED)
    renderSignedIn()
    await screen.findByText('user:Alice')

    vi.mocked(Api.syncUser).mockRejectedValueOnce(new Api.ApiError(401, ''))
    act(() => emitAuth(ALICE))
    await screen.findByText('no-user')

    vi.mocked(Api.syncUser).mockRejectedValue(new TypeError('Failed to fetch'))
    act(() => emitAuth(ALICE))
    await waitFor(() => expect(Api.syncUser).toHaveBeenCalledTimes(3))
    expect(screen.getByText('loading')).toBeInTheDocument()
  })
})

describe('lists stored on the device', () => {
  const STORED = {
    cursor: 'c1',
    full: true,
    header: null,
    items: [],
    purchases: [],
    stores: [],
    members: [],
    deleted: {},
  }
  const saveCopy = (listId: string) =>
    listCopyWriter(listId)(null, STORED, applyChanges(null, STORED))

  it('are removed when the user signs out', async () => {
    vi.mocked(Api.syncUser).mockResolvedValueOnce(SYNCED)
    renderSignedIn()
    await screen.findByText('user:Alice')
    await saveCopy('list-1')

    act(() => emitAuth(null))

    await screen.findByText('no-user')
    expect(await loadListCopy('list-1')).toBeNull()
  })

  it('are removed when the app opens with nobody signed in', async () => {
    await saveCopy('list-1')
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    )
    act(() => emitAuth(null))

    await screen.findByText('no-user')
    expect(await loadListCopy('list-1')).toBeNull()
  })

  it('are removed when the server refuses the user', async () => {
    await saveCopy('list-1')
    vi.mocked(Api.syncUser).mockRejectedValue(new Api.ApiError(401, ''))
    renderSignedIn()

    await screen.findByText('no-user')
    expect(await loadListCopy('list-1')).toBeNull()
  })

  function Dashboard() {
    useLists()
    return <p>dashboard</p>
  }

  function DashboardWhenSignedIn() {
    return useAuth().user ? <Dashboard /> : <p>no-user</p>
  }

  it.each([
    ['is not saved after a sign-out', true],
    ['is saved when the user only left the screen', false],
  ])('a dashboard read still in flight %s', async (_, signsOut) => {
    let answer!: (lists: unknown[]) => void
    vi.mocked(Api.syncUser).mockResolvedValueOnce(SYNCED)
    vi.mocked(Api.getLists).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve
      }),
    )
    const view = render(
      <AuthProvider>
        <DashboardWhenSignedIn />
      </AuthProvider>,
    )
    act(() => emitAuth(ALICE))
    await screen.findByText('dashboard')

    if (signsOut) {
      act(() => emitAuth(null))
      await screen.findByText('no-user')
    } else {
      view.unmount()
    }
    await act(async () => answer([]))

    expect(loadDashboardCache('u1')).toEqual(signsOut ? null : [])
  })

  it('stay when a signed-in cold start cannot reach the server', async () => {
    vi.mocked(Api.syncUser).mockResolvedValueOnce(SYNCED)
    const first = renderSignedIn()
    await screen.findByText('user:Alice')
    await saveCopy('list-1')
    first.unmount()

    vi.mocked(Api.syncUser).mockRejectedValue(new TypeError('Failed to fetch'))
    renderSignedIn()

    await screen.findByText('user:Alice')
    expect(await loadListCopy('list-1')).not.toBeNull()
  })
})

describe('classify consent', () => {
  function ConsentProbe() {
    const { user, recordClassifyConsent } = useAuth()
    if (!user) return <p>no-user</p>
    return (
      <button
        type="button"
        onClick={() => void recordClassifyConsent('granted')}
      >
        classify:{String(user.classifyConsent)}
      </button>
    )
  }

  function renderConsent() {
    render(
      <AuthProvider>
        <ConsentProbe />
      </AuthProvider>,
    )
    act(() => emitAuth(ALICE))
  }

  it('reads the consent the server holds', async () => {
    vi.mocked(Api.syncUser).mockResolvedValueOnce({
      ...SYNCED,
      classify_consent: 'declined',
    })
    renderConsent()
    expect(await screen.findByText('classify:declined')).toBeInTheDocument()
  })

  it('records a choice on the server, in the profile and in the cache', async () => {
    vi.mocked(Api.syncUser).mockResolvedValueOnce(SYNCED)
    renderConsent()
    const button = await screen.findByText('classify:null')
    act(() => button.click())

    expect(await screen.findByText('classify:granted')).toBeInTheDocument()
    expect(Api.setClassifyConsent).toHaveBeenCalledWith(
      expect.any(Function),
      'granted',
    )
    expect(localStorage.getItem('cqs_user')).toContain(
      '"classifyConsent":"granted"',
    )
  })
})
