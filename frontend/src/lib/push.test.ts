import type { Mock } from 'vitest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { fakeMessaging } = vi.hoisted(() => ({
  fakeMessaging: { __brand: 'messaging' as const },
}))

vi.mock('./firebase', () => ({
  getMessagingIfSupported: vi.fn(() => Promise.resolve(fakeMessaging)),
}))
vi.mock('./environment', () => ({ FIREBASE_VAPID_KEY: 'vapid-key' }))
vi.mock('firebase/messaging', () => ({
  getToken: vi.fn(),
  deleteToken: vi.fn(() => Promise.resolve(true)),
}))
vi.mock('./api', () => ({
  registerPushToken: vi.fn(() => Promise.resolve(null)),
  deletePushToken: vi.fn(() => Promise.resolve(null)),
}))

import { deleteToken, getToken } from 'firebase/messaging'
import { deletePushToken, registerPushToken } from './api'
import { getMessagingIfSupported } from './firebase'
import {
  canReceivePush,
  disablePush,
  enablePush,
  permissionState,
  syncPushToken,
} from './push'

const SUBSCRIBED_KEY = 'push-device-subscribed'
const getAuthToken = () => Promise.resolve('auth')

describe('canReceivePush', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it('is false when the browser has no Notification API', () => {
    vi.stubGlobal('Notification', undefined)
    expect(canReceivePush({ isIOS: false, isInstalled: false })).toBe(false)
  })

  it('is false on iOS outside a home-screen install', () => {
    vi.stubGlobal('Notification', { permission: 'default' })
    expect(canReceivePush({ isIOS: true, isInstalled: false })).toBe(false)
  })

  it('is true on iOS once installed', () => {
    vi.stubGlobal('Notification', { permission: 'default' })
    expect(canReceivePush({ isIOS: true, isInstalled: true })).toBe(true)
  })

  it('is true in a desktop or Android browser without install', () => {
    vi.stubGlobal('Notification', { permission: 'default' })
    expect(canReceivePush({ isIOS: false, isInstalled: false })).toBe(true)
  })
})

describe('permissionState', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  it('reports unsupported when Notification is absent', () => {
    vi.stubGlobal('Notification', undefined)
    expect(permissionState()).toBe('unsupported')
  })

  it('reflects the browser permission', () => {
    vi.stubGlobal('Notification', { permission: 'denied' })
    expect(permissionState()).toBe('denied')
  })
})

describe('token lifecycle', () => {
  let requestPermission: Mock

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    requestPermission = vi.fn(() => Promise.resolve('granted'))
    vi.stubGlobal('Notification', { permission: 'default', requestPermission })
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { ready: Promise.resolve({ scope: '/' }) },
      configurable: true,
    })
    ;(getToken as Mock).mockResolvedValue('fcm-tok')
  })

  it('enablePush requests permission before ever fetching a token', async () => {
    await expect(enablePush(getAuthToken)).resolves.toBe('enabled')

    expect(requestPermission.mock.invocationCallOrder[0]).toBeLessThan(
      (getToken as Mock).mock.invocationCallOrder[0],
    )
    expect(getToken).toHaveBeenCalledWith(fakeMessaging, {
      vapidKey: 'vapid-key',
      serviceWorkerRegistration: { scope: '/' },
    })
    expect(registerPushToken).toHaveBeenCalledWith(getAuthToken, 'fcm-tok')
    expect(localStorage.getItem(SUBSCRIBED_KEY)).toBe('1')
  })

  it('enablePush asks for permission inside the tap, before any await', () => {
    requestPermission.mockReturnValue(new Promise(() => undefined))
    void enablePush(getAuthToken)
    expect(requestPermission).toHaveBeenCalledOnce()
  })

  it('enablePush stops at a denied prompt without fetching a token', async () => {
    requestPermission.mockResolvedValue('denied')

    await expect(enablePush(getAuthToken)).resolves.toBe('not-granted')

    expect(getToken).not.toHaveBeenCalled()
    expect(registerPushToken).not.toHaveBeenCalled()
    expect(localStorage.getItem(SUBSCRIBED_KEY)).toBeNull()
  })

  it('enablePush rejects when Notification is unavailable', async () => {
    vi.stubGlobal('Notification', undefined)
    await expect(enablePush(getAuthToken)).rejects.toThrow()
    expect(getToken).not.toHaveBeenCalled()
  })

  it('enablePush rejects when messaging is not supported', async () => {
    vi.mocked(getMessagingIfSupported).mockResolvedValueOnce(null)
    await expect(enablePush(getAuthToken)).rejects.toThrow()
    expect(localStorage.getItem(SUBSCRIBED_KEY)).toBeNull()
  })

  it('enablePush rejects when FCM gives no token', async () => {
    ;(getToken as Mock).mockResolvedValue('')
    await expect(enablePush(getAuthToken)).rejects.toThrow()
    expect(registerPushToken).not.toHaveBeenCalled()
    expect(localStorage.getItem(SUBSCRIBED_KEY)).toBeNull()
  })

  it('enablePush gives up on a service worker that never gets ready', async () => {
    vi.useFakeTimers()
    try {
      Object.defineProperty(navigator, 'serviceWorker', {
        value: { ready: new Promise(() => undefined) },
        configurable: true,
      })
      const rejected = expect(enablePush(getAuthToken)).rejects.toThrow()
      await vi.advanceTimersByTimeAsync(10_000)
      await rejected
    } finally {
      vi.useRealTimers()
    }
  })

  it('disablePush deletes the token and clears the opt-in', async () => {
    localStorage.setItem(SUBSCRIBED_KEY, '1')

    await disablePush(getAuthToken)

    expect(deletePushToken).toHaveBeenCalledWith(getAuthToken, 'fcm-tok')
    expect(deleteToken).toHaveBeenCalled()
    expect(localStorage.getItem(SUBSCRIBED_KEY)).toBeNull()
  })

  it('disablePush clears the opt-in even when the token lookup fails', async () => {
    localStorage.setItem(SUBSCRIBED_KEY, '1')
    ;(getToken as Mock).mockRejectedValue(new Error('permission blocked'))

    await disablePush(getAuthToken)

    expect(localStorage.getItem(SUBSCRIBED_KEY)).toBeNull()
    expect(deletePushToken).not.toHaveBeenCalled()
  })

  it('syncPushToken refreshes a token this device opted into', async () => {
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission })
    localStorage.setItem(SUBSCRIBED_KEY, '1')
    ;(getToken as Mock).mockResolvedValue('rotated-tok')

    await syncPushToken(getAuthToken)

    expect(registerPushToken).toHaveBeenCalledWith(getAuthToken, 'rotated-tok')
  })

  it('syncPushToken does NOT resurrect a token the user turned off', async () => {
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission })

    await syncPushToken(getAuthToken)

    expect(getToken).not.toHaveBeenCalled()
    expect(registerPushToken).not.toHaveBeenCalled()
  })

  it('syncPushToken clears the opt-in when permission was revoked out-of-band', async () => {
    vi.stubGlobal('Notification', { permission: 'denied', requestPermission })
    localStorage.setItem(SUBSCRIBED_KEY, '1')
    ;(getToken as Mock).mockRejectedValue(new Error('permission blocked'))

    await syncPushToken(getAuthToken)

    expect(localStorage.getItem(SUBSCRIBED_KEY)).toBeNull()
    expect(registerPushToken).not.toHaveBeenCalled()
  })
})
