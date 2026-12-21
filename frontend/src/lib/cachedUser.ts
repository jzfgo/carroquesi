export type Consent = 'granted' | 'declined' | null

export interface AuthUser {
  id: string
  displayName: string
  photoUrl: string | null
  email: string
  features: string[]
  receiptConsent: Consent
  classifyConsent: Consent
}

const KEY = 'cqs_user'

export function loadCachedUser(uid: string): AuthUser | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const cached = JSON.parse(raw) as { uid?: string; user?: AuthUser }
    return cached.uid === uid && cached.user ? cached.user : null
  } catch {
    return null
  }
}

export function saveCachedUser(uid: string, user: AuthUser): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ uid, user }))
  } catch {
    return
  }
}

export function clearCachedUser(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    return
  }
}
