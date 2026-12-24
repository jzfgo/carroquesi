import { ApiError } from './api'
import { hasApiDetail } from './apiDetail'

export function isWorthRetrying(err: unknown): boolean {
  if (hasApiDetail(err, 503, 'Receipt reading is not configured')) return false
  return !(err instanceof ApiError) || err.status === 429 || err.status >= 500
}
