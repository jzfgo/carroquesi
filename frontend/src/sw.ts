/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import {
  cleanupOutdatedCaches,
  precacheAndRoute,
  type PrecacheEntry,
} from 'workbox-precaching'
import { registerRoute } from 'workbox-routing'
import { NetworkOnly } from 'workbox-strategies'
import { buildNotification, type PushPayload } from './lib/pushCopy'

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (string | PrecacheEntry)[]
}

const BACKEND_URL = (
  import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'
).replace(/\/$/, '')

function escapeRegex(str: string) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

registerRoute(new RegExp(`^${escapeRegex(BACKEND_URL)}/`), new NetworkOnly())

self.addEventListener('push', (event: PushEvent) => {
  if (!event.data) return
  let payload: PushPayload
  try {
    const raw = event.data.json() as { data?: PushPayload } & PushPayload
    payload = (raw.data ?? raw) as PushPayload
  } catch {
    return
  }
  if (!payload.list_id) return

  const note = buildNotification(payload)
  event.waitUntil(
    self.registration.showNotification(note.title, {
      body: note.body,
      tag: note.tag,
      icon: '/pwa-192x192.png',
      badge: '/monochrome.svg',
      data: { url: note.url },
    }),
  )
})

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close()
  const url =
    (event.notification.data as { url?: string } | undefined)?.url ?? '/'

  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })
      const existing = all[0] as WindowClient | undefined
      if (existing) {
        await existing.focus()
        existing.postMessage({ type: 'NAVIGATE', url })
        return
      }
      await self.clients.openWindow(url)
    })(),
  )
})

self.skipWaiting()
clientsClaim()
