import { describe, expect, it } from 'vitest'
import type { NameMapping } from '../types'
import { mappingFits } from './fieldLimits'

type Limit = { maxLength: number }

const [openapi] = Object.values(
  import.meta.glob<{
    components: {
      schemas: {
        NameMappingCreate: {
          properties: {
            store: Limit
            receipt_name: Limit
            item_name: Limit
            item_brand: { anyOf: [Limit, unknown] }
          }
        }
      }
    }
  }>('../../../backend/openapi.json', { eager: true, import: 'default' }),
)
const api = openapi.components.schemas.NameMappingCreate.properties

const mapping: NameMapping = {
  store: 'Mercadona',
  receipt_name: 'LECHE ENT',
  item_name: 'Leche',
  item_brand: null,
}

describe('mappingFits', () => {
  it.each([
    ['store', api.store.maxLength],
    ['receipt_name', api.receipt_name.maxLength],
    ['item_name', api.item_name.maxLength],
    ['item_brand', api.item_brand.anyOf[0].maxLength],
  ] as const)('accepts %s up to the API limit of %i', (field, limit) => {
    expect(mappingFits({ ...mapping, [field]: 'a'.repeat(limit) })).toBe(true)
    expect(mappingFits({ ...mapping, [field]: 'a'.repeat(limit + 1) })).toBe(
      false,
    )
  })

  it('accepts a mapping with no brand', () => {
    expect(mappingFits(mapping)).toBe(true)
  })
})
