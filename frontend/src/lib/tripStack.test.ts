import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ListItem, PurchaseHeader } from '../types'
import { isSettled, tripsOf } from './tripStack'
import vectors from './tripStackVectors.json'

const header = (change: Partial<PurchaseHeader> = {}): PurchaseHeader => ({
  id: 't1',
  list_id: 'l1',
  opened_at: '2026-07-10T09:00:00Z',
  tears_off_at: '2026-07-11T00:00:00Z',
  closed_at: '2026-07-10T20:00:00Z',
  store: 'Lidl',
  total: 12.5,
  has_receipt: true,
  receipt: { scan_id: 's1', content_type: 'image/jpeg', pages: null },
  ...change,
})

const line = (change: Partial<ListItem>) =>
  ({
    id: 'leche',
    name: 'Leche',
    purchase_id: 't1',
    purchased: true,
    purchased_at: '2026-07-10T10:00:00Z',
    created_at: '2026-07-10T09:00:00Z',
    price: null,
    price_per: null,
    quantity: null,
    purchased_quantity: null,
    ...change,
  }) as ListItem

describe('the stack built from the copy', () => {
  it('equals the answer of the server on the shared vectors', () => {
    const stack = tripsOf(
      vectors.purchases.map(header),
      vectors.lines.map((row) => line(row as Partial<ListItem>)),
    ).filter(isSettled)

    expect(
      stack.map(({ id, items_total, items }) => ({
        id,
        items_total,
        items: items?.map((item) => item.id),
      })),
    ).toEqual(vectors.stack)
  })

  it('keeps every field of the header and counts the lines', () => {
    const leche = line({ price: 1.5 })
    expect(tripsOf([header()], [leche, line({ purchase_id: null })])).toEqual([
      { ...header(), line_count: 1, items_total: 1.5, items: [leche] },
    ])
  })

  it('leaves out a line with no purchase yet, and one just taken back', () => {
    const [trip] = tripsOf(
      [header()],
      [line({ id: 'new', purchase_id: null }), line({ purchased_at: null })],
    )
    expect(trip.items).toEqual([])
  })

  it('drops an unclosed trip with its last line, and keeps a closed one', () => {
    const trips = tripsOf(
      [header({ id: 'open', closed_at: null }), header()],
      [],
    )
    expect(trips.map((trip) => trip.id)).toEqual(['t1'])
  })
})

describe('isSettled', () => {
  afterEach(() => void vi.useRealTimers())

  it.each([
    ['2026-07-10T23:59:59Z', false],
    ['2026-07-11T00:00:00Z', true],
  ])('an unclosed trip at %s: %s', (now, expected) => {
    vi.useFakeTimers({ now: new Date(now) })
    expect(isSettled(header({ closed_at: null }))).toBe(expected)
  })
})
