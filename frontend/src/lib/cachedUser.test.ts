import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearCachedUser,
  loadCachedUser,
  saveCachedUser,
  type AuthUser,
} from './cachedUser'

const user: AuthUser = {
  id: 'u1',
  displayName: 'Alice',
  photoUrl: null,
  email: 'alice@example.com',
  features: [],
  receiptConsent: null,
  classifyConsent: null,
}

beforeEach(() => {
  localStorage.removeItem('cqs_user')
})

describe('cachedUser', () => {
  it('returns the saved profile for the same uid', () => {
    saveCachedUser('fb-1', user)
    expect(loadCachedUser('fb-1')).toEqual(user)
  })

  it('reads a consent the cached profile predates as never asked', () => {
    localStorage.setItem(
      'cqs_user',
      JSON.stringify({
        uid: 'fb-1',
        user: {
          ...user,
          receiptConsent: undefined,
          classifyConsent: undefined,
        },
      }),
    )
    expect(loadCachedUser('fb-1')).toEqual(user)
  })

  it('returns nothing for another uid', () => {
    saveCachedUser('fb-1', user)
    expect(loadCachedUser('fb-2')).toBeNull()
  })

  it('returns nothing for an entry with the uid but no profile', () => {
    localStorage.setItem('cqs_user', JSON.stringify({ uid: 'fb-1' }))
    expect(loadCachedUser('fb-1')).toBeNull()
  })

  it('returns nothing after clearing', () => {
    saveCachedUser('fb-1', user)
    clearCachedUser()
    expect(loadCachedUser('fb-1')).toBeNull()
  })

  it('returns nothing for a corrupt entry', () => {
    localStorage.setItem('cqs_user', '{not json')
    expect(loadCachedUser('fb-1')).toBeNull()
  })

  it('survives unavailable storage', () => {
    const fail = () => {
      throw new Error('denied')
    }
    const spies = [
      vi.spyOn(localStorage, 'getItem').mockImplementation(fail),
      vi.spyOn(localStorage, 'setItem').mockImplementation(fail),
      vi.spyOn(localStorage, 'removeItem').mockImplementation(fail),
    ]
    try {
      expect(() => saveCachedUser('fb-1', user)).not.toThrow()
      expect(() => clearCachedUser()).not.toThrow()
      expect(loadCachedUser('fb-1')).toBeNull()
    } finally {
      spies.forEach((s) => s.mockRestore())
    }
  })
})
