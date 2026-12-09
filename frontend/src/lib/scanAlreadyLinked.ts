import { ApiError } from './api'

export function isScanAlreadyLinked(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 409) return false
  try {
    return (
      (JSON.parse(err.message) as { detail?: unknown }).detail ===
      'scan_already_linked'
    )
  } catch {
    return false
  }
}
