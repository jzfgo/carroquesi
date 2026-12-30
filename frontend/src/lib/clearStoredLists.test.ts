import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearStoredLists } from './clearStoredLists'
import { loadDashboardCache, saveDashboardCache } from './dashboardCache'
import {
  _resetCacheForTesting,
  isDismissed,
  writeDismissal,
} from './dismissedSuggestions'
import { applyChanges } from './listCopy'
import { listCopyWriter, loadListCopy } from './listStore'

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

beforeEach(() => {
  localStorage.clear()
  _resetCacheForTesting()
})

describe('clearStoredLists', () => {
  it('removes every list, dashboard and dismissed product name', async () => {
    await saveCopy('list-1')
    await saveCopy('list-2')
    saveDashboardCache('u1', [])
    saveDashboardCache('u2', [])
    writeDismissal('Leche', 3)

    clearStoredLists()

    expect(await loadListCopy('list-1')).toBeNull()
    expect(await loadListCopy('list-2')).toBeNull()
    expect(loadDashboardCache('u1')).toBeNull()
    expect(loadDashboardCache('u2')).toBeNull()
    expect(isDismissed('Leche')).toBe(false)
    expect(localStorage.length).toBe(0)
  })

  it('keeps the preferences of the device', () => {
    localStorage.setItem('cqs_theme', 'dark')
    localStorage.setItem('list-order-u1', '["list-1"]')

    clearStoredLists()

    expect(localStorage.getItem('cqs_theme')).toBe('dark')
    expect(localStorage.getItem('list-order-u1')).toBe('["list-1"]')
  })

  it('survives unavailable storage', () => {
    localStorage.setItem('cqs_dashboard_cache_u1', '{}')
    const spy = vi.spyOn(localStorage, 'removeItem').mockImplementation(() => {
      throw new Error('denied')
    })
    try {
      expect(() => clearStoredLists()).not.toThrow()
    } finally {
      spy.mockRestore()
    }
  })
})
