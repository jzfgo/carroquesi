import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearStoredLists } from './clearStoredLists'
import { loadDashboardCache, saveDashboardCache } from './dashboardCache'
import {
  _resetCacheForTesting,
  isDismissed,
  writeDismissal,
} from './dismissedSuggestions'
import { loadListCache, saveListCache } from './listCache'

beforeEach(() => {
  localStorage.clear()
  _resetCacheForTesting()
})

describe('clearStoredLists', () => {
  it('removes every list, dashboard and dismissed product name', () => {
    saveListCache('list-1', { items: [], members: [] })
    saveListCache('list-2', { items: [], members: [] })
    saveDashboardCache('u1', [])
    saveDashboardCache('u2', [])
    writeDismissal('Leche', 3)

    clearStoredLists()

    expect(loadListCache('list-1')).toBeNull()
    expect(loadListCache('list-2')).toBeNull()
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
    localStorage.setItem('cqs_list_cache_list-1', '{}')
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
