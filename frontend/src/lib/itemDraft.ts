import type { ListItem, PackSource } from '../types'
import type { PackFormat } from './itemCost'
import { withOwnBrandStore } from './ownBrands'
import { samePack } from './packFormat'

export type FichaStep =
  | 'main'
  | 'rename'
  | 'brand'
  | 'quantity'
  | 'format'
  | 'stores'
  | 'code'
  | 'confirm-code'
  | 'price'
  | 'category'

export interface ItemDraft {
  name?: string
  brand?: string | null
  quantity?: string | null
  stores?: string[]
  pack?: PackFormat | null
  pack_source?: PackSource
  undo_pack_from_name?: boolean
  ean?: string | null
  category?: string
  price?: ListItem['price']
  price_per?: ListItem['price_per']
}

export function shownLine(item: ListItem, draft: ItemDraft): ListItem {
  const line = { ...item, ...draft, category: item.category }
  if (!draft.brand || draft.brand === item.brand) return line
  return { ...line, stores: withOwnBrandStore(draft.brand, line.stores) }
}

const sameStores = (a: string[], b: string[]) =>
  a.length === b.length && a.every((s, i) => s === b[i])

export function draftChanges(item: ListItem, draft: ItemDraft): ItemDraft {
  const patch: ItemDraft = {}
  if (draft.name !== undefined && draft.name !== item.name) {
    patch.name = draft.name
  }
  if (draft.brand !== undefined && draft.brand !== item.brand) {
    patch.brand = draft.brand
  }
  if (draft.quantity !== undefined && draft.quantity !== item.quantity) {
    patch.quantity = draft.quantity
  }
  if (draft.stores && !sameStores(draft.stores, item.stores)) {
    patch.stores = draft.stores
  }
  const undoneOnly = draft.undo_pack_from_name && draft.pack === null
  if (
    draft.pack !== undefined &&
    !undoneOnly &&
    !samePack(draft.pack, item.pack ?? null)
  ) {
    patch.pack = draft.pack
    if (draft.pack_source) patch.pack_source = draft.pack_source
  }
  if (draft.ean !== undefined && draft.ean !== item.ean) {
    patch.ean = draft.ean
  }
  if (draft.undo_pack_from_name) patch.undo_pack_from_name = true
  if (
    draft.category !== undefined &&
    (draft.category !== item.category?.id || item.category_source !== 'typed')
  ) {
    patch.category = draft.category
  }
  if (
    draft.price !== undefined &&
    (draft.price !== item.price || draft.price_per !== item.price_per)
  ) {
    patch.price = draft.price
    patch.price_per = draft.price_per
  }
  return patch
}
