import type { ApiList } from '../types'
import { removeStoredKeys } from './removeStoredKeys'

const PREFIX = 'cqs_dashboard_cache_'
const cacheKey = (userId: string) => PREFIX + userId

export function loadDashboardCache(userId: string): ApiList[] | null {
  try {
    const raw = localStorage.getItem(cacheKey(userId))
    return raw ? (JSON.parse(raw) as ApiList[]) : null
  } catch {
    return null
  }
}

export function saveDashboardCache(userId: string, lists: ApiList[]) {
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify(lists))
  } catch {
    return
  }
}

export function clearDashboardCaches(): void {
  removeStoredKeys(PREFIX)
}

export function patchDashboardCache(
  userId: string,
  listId: string,
  patch: Partial<ApiList>,
) {
  const cached = loadDashboardCache(userId)
  if (!cached) return
  saveDashboardCache(
    userId,
    cached.map((list) => (list.id === listId ? { ...list, ...patch } : list)),
  )
}
