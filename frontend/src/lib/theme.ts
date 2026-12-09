export type ThemePreference = 'light' | 'dark' | 'system'

const KEY = 'cqs_theme'

type Listener = (pref: ThemePreference) => void

const listeners = new Set<Listener>()

export function getPreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(KEY)
    return raw === 'light' || raw === 'dark' ? raw : 'system'
  } catch {
    return 'system'
  }
}

export function setPreference(pref: ThemePreference): void {
  storePreference(pref)
  listeners.forEach((listener) => listener(pref))
}

function storePreference(pref: ThemePreference): void {
  try {
    if (pref === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, pref)
  } catch {
    return
  }
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resolve(
  pref: ThemePreference,
  systemDark: boolean,
): 'light' | 'dark' {
  if (pref === 'system') return systemDark ? 'dark' : 'light'
  return pref
}
