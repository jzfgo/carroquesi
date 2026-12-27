import { describe, expect, it } from 'vitest'
import { storeOffer } from './storeOffer'

const tooLong = 'A'.repeat(101)

describe('storeOffer', () => {
  it('leaves out a store too long to save', () => {
    expect(storeOffer([null, tooLong, 'Lidl'], (raw) => raw)).toEqual(['Lidl'])
  })

  it('offers a long store by its shorter registry name', () => {
    expect(storeOffer([tooLong], () => 'Lidl')).toEqual(['Lidl'])
  })
})
