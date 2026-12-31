import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as push from '../lib/push'
import { usePushInvite } from './usePushInvite'

vi.mock('../lib/firebase', () => ({
  getMessagingIfSupported: vi.fn(async () => null),
}))
vi.mock('../lib/push', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/push')>()),
  enablePush: vi.fn(),
}))

const ANDROID = { isIOS: false, isInstalled: false }
const IPHONE_BROWSER = { isIOS: true, isInstalled: false }

function setPermission(permission: string) {
  vi.stubGlobal('Notification', { permission })
}

function renderInvite(platform = ANDROID, eligible = true) {
  const onToast = vi.fn()
  const { result } = renderHook(() =>
    usePushInvite({
      eligible,
      ...platform,
      getToken: async () => 'auth',
      onToast,
    }),
  )
  return { result, onToast }
}

const advance = (ms: number) =>
  act(() => vi.advanceTimersByTimeAsync(ms).then(() => undefined))

beforeEach(() => {
  localStorage.clear()
  setPermission('default')
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('what it offers', () => {
  it('asks where push works and nobody has answered', () => {
    expect(renderInvite().result.current.kind).toBe('ask')
    expect(
      renderInvite({ isIOS: true, isInstalled: true }).result.current.kind,
    ).toBe('ask')
  })

  it.each(['granted', 'denied'])('stays silent once %s', (permission) => {
    setPermission(permission)
    expect(renderInvite().result.current.kind).toBeNull()
    expect(renderInvite(IPHONE_BROWSER).result.current.kind).toBeNull()
  })

  it('stays silent when the list is not shared', () => {
    expect(renderInvite(ANDROID, false).result.current.kind).toBeNull()
  })

  it('explains the install on an iPhone browser, with or without the API', () => {
    expect(renderInvite(IPHONE_BROWSER).result.current.kind).toBe('install')
    vi.stubGlobal('Notification', undefined)
    expect(renderInvite(IPHONE_BROWSER).result.current.kind).toBe('install')
  })

  it('stays silent on a browser with no notifications', () => {
    vi.stubGlobal('Notification', undefined)
    expect(renderInvite().result.current.kind).toBeNull()
  })

  it('stays silent on a device that dismissed it before', () => {
    localStorage.setItem('push-priming-dismissed', '1')
    expect(renderInvite().result.current.kind).toBeNull()
  })
})

describe('dismissing', () => {
  it('shows the answer, then leaves, then is gone for good', async () => {
    const { result } = renderInvite()
    act(() => void result.current.dismiss())
    expect(localStorage.getItem('push-priming-dismissed')).toBe('1')
    expect(result.current).toMatchObject({ kind: 'declining', leaving: false })

    await advance(200)
    expect(result.current).toMatchObject({ kind: 'declining', leaving: true })
    await advance(199)
    expect(result.current.kind).toBe('declining')
    expect(result.current.retired).toBe(false)
    await advance(1)
    expect(result.current).toMatchObject({ kind: null, retired: true })
  })

  it('leaves at once from the install card, which has no answer to show', async () => {
    const { result } = renderInvite(IPHONE_BROWSER)
    act(() => void result.current.dismiss())
    expect(result.current).toMatchObject({ kind: 'install', leaving: true })
    await advance(200)
    expect(result.current.kind).toBeNull()
  })

  it('waits for nothing under reduced motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
    }))
    const { result } = renderInvite()
    act(() => void result.current.dismiss())
    await advance(0)
    expect(result.current.kind).toBeNull()
  })
})

describe('accepting', () => {
  it('asks the system inside the tap, before any wait', () => {
    vi.mocked(push.enablePush).mockResolvedValue('enabled')
    const { result } = renderInvite()
    act(() => void result.current.accept())
    expect(push.enablePush).toHaveBeenCalledOnce()
    expect(result.current).toMatchObject({ kind: 'enabling', leaving: false })
  })

  it('plays the whole answer before it leaves, however fast the reply', async () => {
    vi.mocked(push.enablePush).mockImplementation(async () => {
      setPermission('granted')
      return 'enabled'
    })
    const { result, onToast } = renderInvite()
    act(() => void result.current.accept())
    await advance(599)
    expect(result.current).toMatchObject({ kind: 'enabling', leaving: false })
    await advance(1)
    expect(result.current).toMatchObject({
      kind: 'enabling',
      leaving: true,
      enabled: false,
    })
    await advance(200)
    expect(result.current).toMatchObject({
      kind: null,
      leaving: false,
      enabled: true,
    })
    expect(onToast).not.toHaveBeenCalled()
  })

  it('leaves on a denial, and confirms nothing', async () => {
    vi.mocked(push.enablePush).mockImplementation(async () => {
      setPermission('denied')
      return 'not-granted'
    })
    const { result, onToast } = renderInvite()
    act(() => void result.current.accept())
    await advance(600)
    expect(result.current.leaving).toBe(true)
    await advance(200)
    expect(result.current).toMatchObject({
      kind: null,
      enabled: false,
      retired: true,
    })
    expect(onToast).not.toHaveBeenCalled()
  })

  it('goes back to the question when the prompt is closed unanswered', async () => {
    vi.mocked(push.enablePush).mockResolvedValue('not-granted')
    const { result } = renderInvite()
    act(() => void result.current.accept())
    await advance(600)
    expect(result.current).toMatchObject({
      kind: 'ask',
      leaving: false,
      retired: false,
    })
  })

  it('stays for a retry after a failure, even with the permission granted', async () => {
    vi.mocked(push.enablePush).mockImplementation(async () => {
      setPermission('granted')
      throw new Error('network')
    })
    const { result, onToast } = renderInvite()
    act(() => void result.current.accept())
    await advance(599)
    expect(onToast).not.toHaveBeenCalled()
    await advance(1)
    expect(result.current).toMatchObject({
      kind: 'ask',
      leaving: false,
      retired: false,
    })
    expect(onToast).toHaveBeenCalledOnce()

    vi.mocked(push.enablePush).mockResolvedValue('enabled')
    act(() => void result.current.accept())
    await advance(800)
    expect(result.current.kind).toBeNull()
  })
})
