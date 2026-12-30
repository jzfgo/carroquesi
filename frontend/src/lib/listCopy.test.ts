import { describe, expect, it } from 'vitest'
import type { ListChanges, ListItem } from '../types'
import {
  applyChanges,
  linesOf,
  membersOf,
  storesOf,
  type ListCopy,
} from './listCopy'

const line = (id: string, change: Partial<ListItem> = {}) =>
  ({
    id,
    list_id: 'l1',
    name: id,
    purchased_at: null,
    created_at: '2026-01-01T00:00:00Z',
    ...change,
  }) as ListItem
const trip = (id: string, total: number) =>
  ({ id, list_id: 'l1', total }) as ListChanges['purchases'][number]
const store = (store_key: string, display_name = store_key) => ({
  store_key,
  display_name,
})
const member = (user_id: string, created_at = '2026-01-01T00:00:00Z') => ({
  id: `m-${user_id}`,
  user_id,
  list_id: 'l1',
  display_name: user_id,
  photo_url: null,
  created_at,
})
const header = { id: 'l1', name: 'Compra', emoji: null, owner_id: 'ana' }

const delta = (change: Partial<ListChanges>): ListChanges => ({
  cursor: 'c2',
  full: false,
  header: null,
  items: [],
  purchases: [],
  stores: [],
  members: [],
  deleted: { items: [], purchases: [], members: [] },
  ...change,
})

const FIRST = delta({
  cursor: 'c1',
  full: true,
  header,
  items: [line('leche'), line('pan')],
  purchases: [trip('t1', 5), trip('t2', 8)],
  stores: [store('lidl')],
  members: [member('ana'), member('bea')],
})

const byKey = (copy: ListCopy) =>
  Object.fromEntries(
    Object.entries(copy).map(([kind, rows]) => [
      kind,
      rows instanceof Map ? Object.fromEntries(rows) : rows,
    ]),
  )

describe('applyChanges', () => {
  it('ends equal to a full read, deletions included', () => {
    const answers = [
      FIRST,
      delta({
        cursor: 'c2',
        items: [line('pan', { quantity: '2' }), line('huevos')],
        purchases: [trip('t1', 6)],
        stores: [store('lidl', 'Lidl'), store('dia')],
        deleted: { items: ['leche'], purchases: ['t2'], members: ['bea'] },
      }),
      delta({ cursor: 'c3', header: { ...header, name: 'Casa' } }),
      delta({ cursor: 'c4', items: [line('leche')], members: [member('eva')] }),
    ]
    const copy = answers.reduce<ListCopy | null>(applyChanges, null)!

    const whole = applyChanges(
      null,
      delta({
        cursor: 'c4',
        full: true,
        header: { ...header, name: 'Casa' },
        items: [line('huevos'), line('leche'), line('pan', { quantity: '2' })],
        purchases: [trip('t1', 6)],
        stores: [store('dia'), store('lidl', 'Lidl')],
        members: [member('ana'), member('eva')],
      }),
    )
    expect(byKey(copy)).toEqual(byKey(whole))
  })

  it('a full answer replaces the copy', () => {
    const copy = applyChanges(
      applyChanges(null, FIRST),
      delta({ full: true, items: [line('pan')] }),
    )
    expect(byKey(copy)).toEqual({
      cursor: 'c2',
      header: null,
      items: { pan: line('pan') },
      purchases: {},
      stores: {},
      members: {},
    })
  })

  it('applies the same answer twice with no harm', () => {
    const answer = delta({
      items: [line('pan', { quantity: '2' })],
      deleted: { items: ['leche'] },
    })
    const once = applyChanges(applyChanges(null, FIRST), answer)
    expect(byKey(applyChanges(once, answer))).toEqual(byKey(once))
  })

  it('leaves the copy it started from alone', () => {
    const copy = applyChanges(null, FIRST)
    const before = byKey(copy)
    applyChanges(copy, delta({ deleted: { items: ['pan'] } }))
    expect(byKey(copy)).toEqual(before)
  })
})

const copyOf = (change: Partial<ListChanges>) =>
  applyChanges(null, delta({ full: true, ...change }))

describe('the order of a copy', () => {
  it('puts pending lines first by creation, then bought ones, newest first', () => {
    const copy = copyOf({
      items: [
        line('bought-old', { purchased_at: '2026-02-01T10:00:00Z' }),
        line('pending-new', { created_at: '2026-03-02T10:00:00Z' }),
        line('bought-new-b', {
          purchased_at: '2026-02-02T10:00:00Z',
          created_at: '2026-01-02T00:00:00Z',
        }),
        line('pending-old', { created_at: '2026-03-01T10:00:00Z' }),
        line('bought-new-a', { purchased_at: '2026-02-02T10:00:00Z' }),
      ],
    })
    expect(linesOf(copy).map((i) => i.id)).toEqual([
      'pending-old',
      'pending-new',
      'bought-new-a',
      'bought-new-b',
      'bought-old',
    ])
  })

  it('does not depend on the order of the answer', () => {
    const items = [line('b'), line('a'), line('c')]
    const ids = (rows: ListItem[]) =>
      linesOf(copyOf({ items: rows })).map((i) => i.id)
    expect(ids(items)).toEqual(['a', 'b', 'c'])
    expect(ids(items.toReversed())).toEqual(['a', 'b', 'c'])
  })

  it('keeps members in the order they joined', () => {
    const members = [
      member('late', '2026-02-01T00:00:00Z'),
      member('b'),
      member('a'),
    ]
    const ids = (rows: typeof members) =>
      membersOf(copyOf({ members: rows })).map((m) => m.user_id)
    expect(ids(members)).toEqual(['a', 'b', 'late'])
    expect(ids(members.toReversed())).toEqual(['a', 'b', 'late'])
  })

  it('sorts the stores by the name on screen', () => {
    const copy = copyOf({ stores: [store('a', 'Lidl'), store('b', 'Ábaco')] })
    expect(storesOf(copy).map((s) => s.display_name)).toEqual(['Ábaco', 'Lidl'])
  })
})
