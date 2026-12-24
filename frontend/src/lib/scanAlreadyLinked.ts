import { hasApiDetail } from './apiDetail'

export function isScanAlreadyLinked(err: unknown): boolean {
  return hasApiDetail(err, 409, 'scan_already_linked')
}
