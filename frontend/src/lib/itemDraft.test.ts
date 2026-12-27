import { expect, test } from 'vitest'
import type { ListItem } from '../types'
import { draftChanges } from './itemDraft'

const item = { stores: ['Lidl', 'Aldi'] } as ListItem

test('the same stores are no change; another order or another store is', () => {
  expect(draftChanges(item, { stores: ['Lidl', 'Aldi'] })).toEqual({})
  for (const stores of [['Aldi', 'Lidl'], ['Lidl'], ['Lidl', 'BM']]) {
    expect(draftChanges(item, { stores })).toEqual({ stores })
  }
})
