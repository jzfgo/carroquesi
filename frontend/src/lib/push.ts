import { deleteToken, getToken as getFcmToken } from 'firebase/messaging'
import { deletePushToken, registerPushToken } from './api'
import { FIREBASE_VAPID_KEY } from './environment'
import { getMessagingIfSupported } from './firebase'

export type PermissionState = 'unsupported' | 'default' | 'granted' | 'denied'

const DEVICE_SUBSCRIBED_KEY = 'push-device-subscribed'
const SERVICE_WORKER_TIMEOUT_MS = 10_000

interface PlatformContext {
  isIOS: boolean
  isInstalled: boolean
}

export type EnablePushResult = 'enabled' | 'not-granted'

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

async function serviceWorkerReady(): Promise<ServiceWorkerRegistration> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Service worker not ready')),
      SERVICE_WORKER_TIMEOUT_MS,
    )
  })
  try {
    return await Promise.race([navigator.serviceWorker.ready, expired])
  } finally {
    clearTimeout(timer)
  }
}

export async function enablePush(
  getAuthToken: () => Promise<string>,
): Promise<EnablePushResult> {
  if (typeof Notification === 'undefined') {
    throw new Error('Notifications are not supported')
  }
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'not-granted'

  const messaging = await getMessagingIfSupported()
  if (!messaging || !FIREBASE_VAPID_KEY) {
    throw new Error('Push messaging is not available')
  }

  const registration = await serviceWorkerReady()
  const token = await getFcmToken(messaging, {
    vapidKey: FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: registration,
  })
  if (!token) throw new Error('FCM returned no token')

  await registerPushToken(getAuthToken, token)
  localStorage.setItem(DEVICE_SUBSCRIBED_KEY, '1')
  return 'enabled'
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
