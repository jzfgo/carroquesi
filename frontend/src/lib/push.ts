import { deleteToken, getToken as getFcmToken } from 'firebase/messaging'
import { deletePushToken, registerPushToken } from './api'
import { FIREBASE_VAPID_KEY } from './environment'
import { getMessagingIfSupported } from './firebase'

export type PermissionState = 'unsupported' | 'default' | 'granted' | 'denied'

const DEVICE_SUBSCRIBED_KEY = 'push-device-subscribed'

interface PlatformContext {
  isIOS: boolean
  isInstalled: boolean
}

export function canReceivePush({
  isIOS,
  isInstalled,
}: PlatformContext): boolean {
  if (typeof Notification === 'undefined') return false
  if (isIOS && !isInstalled) return false
  return true
}

export function permissionState(): PermissionState {
  if (typeof Notification === 'undefined') return 'unsupported'
  return Notification.permission as PermissionState
}

export function isPushEnabled(): boolean {
  return (
    permissionState() === 'granted' &&
    localStorage.getItem(DEVICE_SUBSCRIBED_KEY) === '1'
  )
}

export async function enablePush(
  getAuthToken: () => Promise<string>,
): Promise<string | null> {
  if (typeof Notification === 'undefined') return null
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return null

  const messaging = await getMessagingIfSupported()
  if (!messaging || !FIREBASE_VAPID_KEY) return null

  const registration = await navigator.serviceWorker.ready
  const token = await getFcmToken(messaging, {
    vapidKey: FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: registration,
  })
  if (!token) return null

  await registerPushToken(getAuthToken, token)
  localStorage.setItem(DEVICE_SUBSCRIBED_KEY, '1')
  return token
}

export async function disablePush(
  getAuthToken: () => Promise<string>,
): Promise<void> {
  localStorage.removeItem(DEVICE_SUBSCRIBED_KEY)
  const messaging = await getMessagingIfSupported()
  if (!messaging) return
  const registration = await navigator.serviceWorker.ready
  const token = await getFcmToken(messaging, {
    vapidKey: FIREBASE_VAPID_KEY ?? '',
    serviceWorkerRegistration: registration,
  }).catch(() => null)
  if (token) {
    await deletePushToken(getAuthToken, token).catch(() => undefined)
    await deleteToken(messaging).catch(() => undefined)
  }
}

export async function syncPushToken(
  getAuthToken: () => Promise<string>,
): Promise<void> {
  if (permissionState() === 'denied') {
    await disablePush(getAuthToken).catch(() => undefined)
    return
  }
  if (permissionState() !== 'granted') return
  if (localStorage.getItem(DEVICE_SUBSCRIBED_KEY) !== '1') return
  const messaging = await getMessagingIfSupported()
  if (!messaging || !FIREBASE_VAPID_KEY) return
  const registration = await navigator.serviceWorker.ready
  const token = await getFcmToken(messaging, {
    vapidKey: FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: registration,
  }).catch(() => null)
  if (token) await registerPushToken(getAuthToken, token).catch(() => undefined)
}
