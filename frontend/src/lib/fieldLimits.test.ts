import { describe, expect, it } from 'vitest'
import type { NameMapping } from '../types'
import { mappingFits } from './fieldLimits'

const mapping: NameMapping = {
  store: 'Mercadona',
  receipt_name: 'LECHE ENT',
  item_name: 'Leche',
  item_brand: null,
}

describe('mappingFits', () => {
  it.each([
    ['store', 100],
    ['receipt_name', 200],
    ['item_name', 200],
    ['item_brand', 200],
  ] as const)('accepts %s up to %i characters', (field, limit) => {
    expect(mappingFits({ ...mapping, [field]: 'a'.repeat(limit) })).toBe(true)
    expect(mappingFits({ ...mapping, [field]: 'a'.repeat(limit + 1) })).toBe(
      false,
    )
  })

  it('accepts a mapping with no brand', () => {
    expect(mappingFits(mapping)).toBe(true)
  })
})
