import { describe, expect, it } from 'vitest'
import type { NameMapping } from '../types'
import {
  BRAND_MAX_LENGTH,
  fittingStore,
  mappingFits,
  NAME_MAX_LENGTH,
} from './fieldLimits'

type Limit = { maxLength: number }

type Branded = { properties: { brand: { anyOf: [Limit, unknown] } } }

type OpenApi = {
  components: {
    schemas: {
      ReceiptPriceBatch: {
        properties: { store: { anyOf: [Limit, unknown] } }
      }
      ItemCreate: Branded
      ItemUpdate: Branded
      PurchaseLine: Branded
      PurchaseNewItem: Branded
      NewPurchasedItem: Branded & { properties: { name: Limit } }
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
}

const snapshots = import.meta.glob<OpenApi>(
  ['../../../backend/openapi.json', '../../../../../backend/openapi.json'],
  { eager: true, import: 'default' },
)
const openapi =
  snapshots['../../../backend/openapi.json'] ??
  snapshots['../../../../../backend/openapi.json']
const { schemas } = openapi.components
const api = schemas.NameMappingCreate.properties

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

describe('the receipt save limits', () => {
  it('takes a store up to the API limit', () => {
    const limit = schemas.ReceiptPriceBatch.properties.store.anyOf[0].maxLength
    expect(fittingStore('a'.repeat(limit))).toBe('a'.repeat(limit))
    expect(fittingStore('a'.repeat(limit + 1))).toBeNull()
    expect(fittingStore(null)).toBeNull()
  })

  it('names a new product within the API limit', () => {
    expect(NAME_MAX_LENGTH).toBe(
      schemas.NewPurchasedItem.properties.name.maxLength,
    )
  })
})

describe('the brand limit of the editors', () => {
  it.each([
    'ItemCreate',
    'ItemUpdate',
    'PurchaseLine',
    'PurchaseNewItem',
    'NewPurchasedItem',
  ] as const)('is the API limit of %s', (schema) => {
    expect(BRAND_MAX_LENGTH).toBe(
      schemas[schema].properties.brand.anyOf[0].maxLength,
    )
  })
})
