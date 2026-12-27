import type { NameMapping } from '../types'

export const BRAND_MAX_LENGTH = 200
export const NAME_MAX_LENGTH = 200
const RECEIPT_NAME_MAX_LENGTH = 200
export const STORE_NAME_MAX_LENGTH = 100

export function fittingStore(store: string | null | undefined): string | null {
  return store && store.length <= STORE_NAME_MAX_LENGTH ? store : null
}

export function mappingFits(mapping: NameMapping): boolean {
  return (
    mapping.store.length <= STORE_NAME_MAX_LENGTH &&
    mapping.receipt_name.length <= RECEIPT_NAME_MAX_LENGTH &&
    mapping.item_name.length <= NAME_MAX_LENGTH &&
    (mapping.item_brand?.length ?? 0) <= BRAND_MAX_LENGTH
  )
}
