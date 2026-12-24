import { ApiError } from './api'

export function isWorthRetrying(err: unknown): boolean {
  return !(err instanceof ApiError) || err.status === 429 || err.status >= 500
}
