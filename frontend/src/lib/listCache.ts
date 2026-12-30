import type { BackendMember, ListItem, ListStoreEntry } from '../types'
import { removeStoredKeys } from './removeStoredKeys'

const PREFIX = 'cqs_list_cache_'

export interface ListCache {
  items: ListItem[]
  members: BackendMember[]
  stores?: ListStoreEntry[]
}

export function loadListCache(listId: string): ListCache | null {
  try {
    const raw = localStorage.getItem(PREFIX + listId)
    return raw ? (JSON.parse(raw) as ListCache) : null
  } catch {
    return null
  }
}

export function saveListCache(listId: string, data: ListCache) {
  try {
    localStorage.setItem(PREFIX + listId, JSON.stringify(data))
  } catch {
    return
  }
}

export function clearListCaches(): void {
  removeStoredKeys(PREFIX)
}
