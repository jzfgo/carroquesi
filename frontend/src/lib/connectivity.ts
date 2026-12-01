let online = navigator.onLine
const listeners = new Set<() => void>()

function set(value: boolean) {
  if (online === value) return
  online = value
  for (const listener of listeners) listener()
}

export function isOnline(): boolean {
  return online
}

export function reportRequestOutcome(reachedServer: boolean): void {
  set(reachedServer)
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

window.addEventListener('online', () => set(true))
window.addEventListener('offline', () => set(false))
