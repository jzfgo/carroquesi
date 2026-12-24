import { ApiError } from './api'

export function hasApiDetail(
  err: unknown,
  status: number,
  detail: string,
): boolean {
  if (!(err instanceof ApiError) || err.status !== status) return false
  try {
    return (JSON.parse(err.message) as { detail?: unknown }).detail === detail
  } catch {
    return false
  }
}
