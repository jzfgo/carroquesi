import { fittingStore } from './fieldLimits'
import { storeKey } from './storeKey'

export function storeOffer(
  raws: (string | null | undefined)[],
  displayStore: (raw: string) => string,
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of raws) {
    if (!raw) continue
    const shown = fittingStore(displayStore(raw))
    if (!shown) continue
    const key = storeKey(raw)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(shown)
  }
  return out
}

export function withExtraStore(extra: string[], store: string): string[] {
  return extra.some((x) => storeKey(x) === storeKey(store))
    ? extra
    : [...extra, store]
}
