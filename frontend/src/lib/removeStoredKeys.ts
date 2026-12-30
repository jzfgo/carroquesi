export function removeStoredKeys(prefix: string): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) =>
      localStorage.key(i),
    )
    for (const key of keys) {
      if (key?.startsWith(prefix)) localStorage.removeItem(key)
    }
  } catch {
    return
  }
}
