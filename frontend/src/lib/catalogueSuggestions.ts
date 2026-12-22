import type { ListItem } from '../types'
import { foldText } from './foldText'
import type { PackFormat } from './itemCost'
import { samePack } from './packFormat'

export type CatalogueField = 'name' | 'brand' | 'pack'

export interface Catalogue {
  ean: string
  name: string
  brand: string | null
  pack: PackFormat | null
}

const ORDER: CatalogueField[] = ['name', 'brand', 'pack']

const sameText = (a: string, b: string) =>
  foldText(a.trim()) === foldText(b.trim())

export function differingFields(
  line: Pick<ListItem, 'name' | 'brand' | 'pack' | 'pack_source' | 'price_per'>,
  catalogue: Catalogue,
): CatalogueField[] {
  return ORDER.filter((field) => {
    if (field === 'name') {
      return !!catalogue.name && !sameText(line.name, catalogue.name)
    }
    if (field === 'brand') {
      return (
        !!line.brand &&
        !!catalogue.brand &&
        !sameText(line.brand, catalogue.brand)
      )
    }
    if (line.price_per === 'KILOGRAM') return false
    if (line.pack_source === 'openfoodfacts' || line.pack_source === 'copied') {
      return false
    }
    const pack = line.pack ?? null
    return !!pack && !!catalogue.pack && !samePack(pack, catalogue.pack)
  })
}
