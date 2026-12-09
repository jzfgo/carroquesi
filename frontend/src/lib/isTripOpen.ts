import { parseServerInstant } from './serverInstant'

export function isTripOpen(purchaseEndsAt: string | null | undefined): boolean {
  if (!purchaseEndsAt) return true
  const endsAt = parseServerInstant(purchaseEndsAt)
  return endsAt.getTime() > Date.now()
}
