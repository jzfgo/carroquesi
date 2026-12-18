import { act, fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { LONG_PRESS_MS } from '../hooks/useLongPress'
import type { ListItem } from '../types'
import { ItemCard } from './ItemCard'

const mockUseOnline = vi.fn(() => true)
vi.mock('../hooks/useOnline', () => ({
  useOnline: () => mockUseOnline(),
}))

beforeEach(() => {
  mockUseOnline.mockReturnValue(true)
})

const BASE_ITEM: ListItem = {
  id: 'i1',
  list_id: 'l1',
  name: 'Leche Entera',
  quantity: '2 unidades',
  purchased_quantity: null,
  brand: 'Hacendado',
  stores: ['Mercadona'],
  purchased: false,
  purchased_at: null,
  purchase_has_receipt: false,
  bought_by_weight: false,
  purchase_ends_at: null,
  ean: null,
  price: null,
  price_per: null,
  price_store: null,
  added_by: 'user-1',
  created_at: '',
  updated_at: '',
}

const TODAY = new Date().toISOString().slice(0, 19)
const YESTERDAY = new Date(Date.now() - 48 * 3600_000)
  .toISOString()
  .slice(0, 19)
const ENDED = new Date(Date.now() - 3600_000).toISOString().slice(0, 19)
const STILL_OPEN = new Date(Date.now() + 3600_000).toISOString().slice(0, 19)

function renderCard(
  item: ListItem,
  handlers: Partial<{
    onTogglePurchased: (id: string) => void
    onOpenActions: (id: string) => void
    onClone: (id: string) => void
    onOpenMenu: (id: string) => void
    onDelete: (id: string) => void
    pendingDelete: boolean
    collapsingDelete: boolean
    onUndoDelete: (id: string) => void
    autoFocusUndo: boolean
    onUndoFocused: () => void
  }> = {},
) {
  return render(
    <ItemCard
      item={item}
      onTogglePurchased={handlers.onTogglePurchased ?? (() => {})}
      onOpenActions={handlers.onOpenActions ?? (() => {})}
      onClone={handlers.onClone}
      onOpenMenu={handlers.onOpenMenu}
      onDelete={handlers.onDelete}
      pendingDelete={handlers.pendingDelete}
      collapsingDelete={handlers.collapsingDelete}
      onUndoDelete={handlers.onUndoDelete}
      autoFocusUndo={handlers.autoFocusUndo}
      onUndoFocused={handlers.onUndoFocused}
    />,
  )
}

test('renders item name', () => {
  renderCard(BASE_ITEM)
  expect(screen.getByText('Leche Entera')).toBeInTheDocument()
})

test('renders the quantity column as bare digits for a plain count', () => {
  const { container } = renderCard(BASE_ITEM)
  const qty = container.querySelector('.item-card__qty')
  expect(qty).toHaveTextContent(/^2$/)
  expect(qty?.closest('.item-card__text')).toBeNull()
})

test('the quantity column keeps a weight unit, where it would otherwise be ambiguous', () => {
  const { container } = renderCard({ ...BASE_ITEM, quantity: '1kg' })
  expect(container.querySelector('.item-card__qty')).toHaveTextContent(/^1 KG$/)
})

test('pending meta carries the brand but not the store — the group header names it', () => {
  const { container } = renderCard(BASE_ITEM)
  const meta = container.querySelector('.item-card__meta')
  expect(meta).toHaveTextContent(/^Hacendado$/)
  expect(meta).not.toHaveTextContent('Mercadona')
})

test('omits the meta line on a pending row with no brand', () => {
  const item = { ...BASE_ITEM, brand: null, stores: ['Mercadona'] }
  const { container } = renderCard(item)
  expect(container.querySelector('.item-card__meta')).not.toBeInTheDocument()
})

test('a pending row shows no price even when one is on record', () => {
  const item = { ...BASE_ITEM, price: 1.25 }
  const { container } = renderCard(item)
  expect(container.querySelector('.item-card__amount')).not.toBeInTheDocument()
})

test('pending row carries the pending modifier and an empty circle', () => {
  const { container } = renderCard(BASE_ITEM)
  expect(container.querySelector('.item-card--pending')).toBeInTheDocument()
  const circle = screen.getByRole('checkbox')
  expect(circle).toHaveAttribute('aria-checked', 'false')
  expect(circle.querySelector('svg')).not.toBeInTheDocument()
})

test('every row carries the row-tap chevron', () => {
  const { container } = renderCard(BASE_ITEM)
  expect(container.querySelector('.item-card__chevron')).toBeInTheDocument()
})

test('tapping the circle calls onTogglePurchased', () => {
  const handler = vi.fn()
  renderCard(BASE_ITEM, { onTogglePurchased: handler })
  fireEvent.click(screen.getByRole('checkbox'))
  expect(handler).toHaveBeenCalledWith('i1')
})

test('tapping the row body opens the item actions', () => {
  const handler = vi.fn()
  renderCard(BASE_ITEM, { onOpenActions: handler })
  fireEvent.click(screen.getByRole('button', { name: /leche entera/i }))
  expect(handler).toHaveBeenCalledWith('i1')
})

test('a purchased item on an open trip is in the cart, not bought', () => {
  const item = {
    ...BASE_ITEM,
    purchased: true,
    purchased_at: TODAY,
    purchase_ends_at: STILL_OPEN,
  }
  const { container } = renderCard(item)
  expect(container.querySelector('.item-card--cart')).toBeInTheDocument()
  expect(container.querySelector('.item-card--bought')).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true')
})

test('a purchased item with no trip yet (optimistic write) is in the cart', () => {
  const item = {
    ...BASE_ITEM,
    purchased: true,
    purchased_at: TODAY,
    purchase_ends_at: null,
  }
  const { container } = renderCard(item)
  expect(container.querySelector('.item-card--cart')).toBeInTheDocument()
})

test('an in-cart row shows no amount — no price until the trip closes', () => {
  const item = {
    ...BASE_ITEM,
    purchased: true,
    purchased_at: TODAY,
    purchase_ends_at: STILL_OPEN,
    price: 3.5,
  }
  const { container } = renderCard(item)
  expect(container.querySelector('.item-card__amount')).not.toBeInTheDocument()
})

test('in-cart meta carries the brand alone — no store on any row', () => {
  const item = {
    ...BASE_ITEM,
    purchased: true,
    purchased_at: TODAY,
    purchase_ends_at: STILL_OPEN,
    stores: ['Mercadona'],
  }
  const { container } = renderCard(item)
  expect(container.querySelector('.item-card__meta')).toHaveTextContent(
    /^Hacendado$/,
  )
})

const BOUGHT_ITEM: ListItem = {
  ...BASE_ITEM,
  purchased: true,
  purchased_at: YESTERDAY,
  purchase_ends_at: ENDED,
  quantity: '2',
  purchased_quantity: '487g',
  price: 3.5,
  price_per: null,
  price_store: 'Mercadona',
}

test('a purchased item on a closed trip carries the bought modifier', () => {
  const { container } = renderCard(BOUGHT_ITEM)
  expect(container.querySelector('.item-card--bought')).toBeInTheDocument()
  expect(container.querySelector('.item-card--cart')).not.toBeInTheDocument()
})

test('bought state puts the name and a qty-bearing meta inside the modifier', () => {
  const { container } = renderCard(BOUGHT_ITEM)
  const row = container.querySelector('.item-card--bought')!
  expect(row.querySelector('.item-card__name')).toHaveTextContent(
    'Leche Entera',
  )
  expect(row.querySelector('.item-card__qty')).not.toBeInTheDocument()
  expect(row.querySelector('.item-card__meta')).toHaveTextContent(
    '487 G · Hacendado',
  )
})

test('bought row prints the amount — comma decimal, € after the figure', () => {
  const { container } = renderCard(BOUGHT_ITEM)
  expect(container.querySelector('.item-card__amount-total')).toHaveTextContent(
    /^3,50 €$/,
  )
  expect(
    container.querySelector('.item-card__amount-unit'),
  ).not.toBeInTheDocument()
})

test('a multi-unit record totals the line and drops the unit price beneath', () => {
  const item = {
    ...BOUGHT_ITEM,
    price: 0.89,
    purchased_quantity: '6',
  }
  const { container } = renderCard(item)
  expect(container.querySelector('.item-card__amount-total')).toHaveTextContent(
    /^5,34 €$/,
  )
  expect(container.querySelector('.item-card__amount-unit')).toHaveTextContent(
    /^0,89 €\/UD$/,
  )
})

test('a per-kg record totals by weight with the unit price per KG', () => {
  const item = {
    ...BOUGHT_ITEM,
    price: 2.5,
    price_per: 'KILOGRAM' as const,
    purchased_quantity: '2kg',
  }
  const { container } = renderCard(item)
  expect(container.querySelector('.item-card__amount-total')).toHaveTextContent(
    /^5,00 €$/,
  )
  expect(container.querySelector('.item-card__amount-unit')).toHaveTextContent(
    /^2,50 €\/KG$/,
  )
})

test('a known old price puts a tag before the amount, and no figures', () => {
  const item = {
    ...BOUGHT_ITEM,
    price: 8.82,
    price_per: 'KILOGRAM' as const,
    price_before: 12.6,
    purchased_quantity: '0,346 kg',
  }
  const { container } = renderCard(item)
  const total = container.querySelector('.item-card__amount-total')!
  expect(screen.getByRole('img', { name: 'Precio bajado' })).toBeInTheDocument()
  expect(total).toContainElement(
    screen.getByRole('img', { name: 'Precio bajado' }),
  )
  expect(total).toHaveTextContent(/^3,05 €$/)
  expect(container).not.toHaveTextContent('12,60')
})

test('a record without an old price carries no tag', () => {
  renderCard(BOUGHT_ITEM)
  expect(
    screen.queryByRole('img', { name: 'Precio bajado' }),
  ).not.toBeInTheDocument()
})

test('a per-kg price with no weight shows the unit price, suffixed', () => {
  const item = {
    ...BOUGHT_ITEM,
    price: 2.5,
    price_per: 'KILOGRAM' as const,
    purchased_quantity: null,
    quantity: null,
  }
  const { container } = renderCard(item)
  expect(container.querySelector('.item-card__amount-total')).toHaveTextContent(
    /^2,50 €\/KG$/,
  )
  expect(
    container.querySelector('.item-card__amount-unit'),
  ).not.toBeInTheDocument()
})

test('shows purchased_quantity instead of planned quantity when purchased', () => {
  const { container } = renderCard(BOUGHT_ITEM)
  const meta = container.querySelector('.item-card__meta')
  expect(meta).toHaveTextContent('487 G')
  expect(meta).not.toHaveTextContent(/\b2\b/)
})

test('shows planned quantity as fallback when purchased but no purchased_quantity', () => {
  const { container } = renderCard({
    ...BOUGHT_ITEM,
    purchased_quantity: null,
    quantity: '3',
  })
  expect(container.querySelector('.item-card__meta')).toHaveTextContent('3 UD')
})

test('a bought row names no store — that context is the purchase sheet header', () => {
  const item = { ...BOUGHT_ITEM, price_store: 'Lidl', stores: ['Mercadona'] }
  const { container } = renderCard(item)
  const meta = container.querySelector('.item-card__meta')
  expect(meta).not.toHaveTextContent('Lidl')
  expect(meta).not.toHaveTextContent('Mercadona')
})

test('a non-today record offers re-buy instead of the check', () => {
  const onClone = vi.fn()
  renderCard(BOUGHT_ITEM, { onClone })
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  const rebuy = screen.getByRole('button', { name: /volver a comprar/i })
  fireEvent.click(rebuy)
  expect(onClone).toHaveBeenCalledWith('i1')
})

test('the re-buy icon paints an optically matched 22px circle with a 1.75px stroke', () => {
  renderCard(BOUGHT_ITEM, { onClone: vi.fn() })
  const rebuy = screen.getByRole('button', { name: /volver a comprar/i })
  const svg = rebuy.querySelector('svg')
  if (!svg) throw new Error('missing rebuy svg')
  expect(svg).toHaveAttribute('width', '22')
  expect(svg).toHaveAttribute('height', '22')
  const viewBoxParts = (svg.getAttribute('viewBox') ?? '')
    .trim()
    .split(/\s+/)
    .map(Number)
  const viewBoxWidth = viewBoxParts[2]
  const strokeWidth = Number(svg.getAttribute('stroke-width'))
  const scale = 22 / viewBoxWidth
  const renderedStroke = strokeWidth * scale
  const outerDiameter = 18 * scale + renderedStroke
  expect(renderedStroke).toBeCloseTo(1.75, 5)
  expect(outerDiameter).toBeCloseTo(22, 5)
})

test('a purchase from today keeps the check and gets no re-buy', () => {
  const item = { ...BOUGHT_ITEM, purchased_at: TODAY }
  renderCard(item, { onClone: vi.fn() })
  expect(
    screen.queryByRole('button', { name: /volver a comprar/i }),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true')
})

test('a pending row gets no re-buy control', () => {
  renderCard(BASE_ITEM, { onClone: vi.fn() })
  expect(
    screen.queryByRole('button', { name: /volver a comprar/i }),
  ).not.toBeInTheDocument()
})

test('an in-cart row never re-buys, even with purchased_at still in flight', () => {
  const item = {
    ...BASE_ITEM,
    purchased: true,
    purchased_at: null,
    purchase_ends_at: null,
  }
  renderCard(item, { onClone: vi.fn() })
  expect(
    screen.queryByRole('button', { name: /volver a comprar/i }),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox')).toBeInTheDocument()
})

test('no re-buy control without an onClone handler — the check stays', () => {
  renderCard(BOUGHT_ITEM)
  expect(
    screen.queryByRole('button', { name: /volver a comprar/i }),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('checkbox')).toBeInTheDocument()
})

test('the circle renders dashed while offline', () => {
  mockUseOnline.mockReturnValue(false)
  const { container } = renderCard(BASE_ITEM)
  expect(
    container.querySelector('.item-card__circle--offline'),
  ).toBeInTheDocument()
})

test('the circle is not dashed while online', () => {
  const { container } = renderCard(BASE_ITEM)
  expect(
    container.querySelector('.item-card__circle--offline'),
  ).not.toBeInTheDocument()
})

describe('a record with a pack format (21b)', () => {
  const water: ListItem = {
    ...BOUGHT_ITEM,
    name: 'Agua mineral',
    brand: 'Bezoya',
    price: 3.48,
    purchased_quantity: '2',
    pack: { count: 6, content: 1.5, unit: 'l' },
  }

  test('puts the format in the meta, between quantity and brand', () => {
    const { container } = renderCard(water)
    expect(container.querySelector('.item-card__meta')).toHaveTextContent(
      '2 UD · 6 × 1,5 L · Bezoya',
    )
  })

  test('prints the shelf-label price under the line total', () => {
    const { container } = renderCard(water)
    expect(
      container.querySelector('.item-card__amount-total'),
    ).toHaveTextContent(/^6,96 €$/)
    expect(
      container.querySelector('.item-card__amount-unit'),
    ).toHaveTextContent(/^0,39 €\/L$/)
  })

  test('shows the shelf-label price for a single pack too', () => {
    const item = {
      ...water,
      price: 1.15,
      purchased_quantity: '1',
      pack: { count: 1, content: 108, unit: 'g' as const },
    }
    const { container } = renderCard(item)
    expect(container.querySelector('.item-card__meta')).toHaveTextContent(
      '1 UD · 108 G · Bezoya',
    )
    expect(
      container.querySelector('.item-card__amount-unit'),
    ).toHaveTextContent(/^10,65 €\/KG$/)
  })

  test('prices a count-only pack per unit of the pack', () => {
    const item = {
      ...water,
      price: 3.6,
      purchased_quantity: '1',
      pack: { count: 12, content: null, unit: null },
    }
    const { container } = renderCard(item)
    expect(container.querySelector('.item-card__meta')).toHaveTextContent(
      'PACK DE 12',
    )
    expect(
      container.querySelector('.item-card__amount-unit'),
    ).toHaveTextContent(/^0,30 €\/UD$/)
  })

  test('a weighed line shows no format', () => {
    const item = {
      ...water,
      price: 2.19,
      price_per: 'KILOGRAM' as const,
      purchased_quantity: '1,02 kg',
    }
    const { container } = renderCard(item)
    expect(container.querySelector('.item-card__meta')).not.toHaveTextContent(
      '1,5 L',
    )
    expect(
      container.querySelector('.item-card__amount-unit'),
    ).toHaveTextContent(/^2,19 €\/KG$/)
  })
})

describe('pending and in-cart rows with a pack format (30a/33a)', () => {
  const water: ListItem = {
    ...BASE_ITEM,
    name: 'Agua mineral',
    brand: 'Bezoya',
    quantity: '2',
    pack: { count: 6, content: 1.5, unit: 'l' },
  }

  test('pending row shows format before brand in the meta', () => {
    const { container } = renderCard(water)
    expect(container.querySelector('.item-card__meta')).toHaveTextContent(
      /^6 × 1,5 L · Bezoya$/,
    )
  })

  test('in-cart row shows the same format and brand in the meta', () => {
    const { container } = renderCard({
      ...water,
      purchased: true,
      purchased_at: TODAY,
      purchase_ends_at: STILL_OPEN,
    })
    expect(container.querySelector('.item-card--cart')).toBeInTheDocument()
    expect(container.querySelector('.item-card__meta')).toHaveTextContent(
      /^6 × 1,5 L · Bezoya$/,
    )
  })

  test('pending row with a format and no brand shows the format alone', () => {
    const { container } = renderCard({ ...water, brand: null })
    expect(container.querySelector('.item-card__meta')).toHaveTextContent(
      /^6 × 1,5 L$/,
    )
  })

  test('a weighed pending line shows no format even with a stored pack', () => {
    const { container } = renderCard({
      ...water,
      price_per: 'KILOGRAM' as const,
      quantity: '1kg',
    })
    expect(container.querySelector('.item-card__meta')).toHaveTextContent(
      /^Bezoya$/,
    )
  })

  test('pending row formats a count-only pack as PACK DE N', () => {
    const { container } = renderCard({
      ...water,
      name: 'Papel higiénico',
      brand: 'Scottex',
      pack: { count: 12, content: null, unit: null },
    })
    expect(container.querySelector('.item-card__meta')).toHaveTextContent(
      /^PACK DE 12 · Scottex$/,
    )
  })

  test('the quantity column stays bare digits when a format is set', () => {
    const { container } = renderCard(water)
    expect(container.querySelector('.item-card__qty')).toHaveTextContent(/^2$/)
  })
})

test('the container is its own meta segment, after the size', () => {
  const { container } = renderCard({
    ...BOUGHT_ITEM,
    purchased_quantity: null,
    quantity: '2',
    brand: 'Bezoya',
    pack: { count: 6, content: 1.5, unit: 'l', container: 'botella' },
  })
  const segments = [
    ...container.querySelectorAll('.item-card__meta .item-card__segment'),
  ].map((s) => s.textContent)
  expect(segments).toEqual(['2 UD ·', '6 × 1,5 L ·', 'BOTELLA ·', 'Bezoya'])
})

test('a container alone gives no price per litre', () => {
  const { container } = renderCard({
    ...BOUGHT_ITEM,
    purchased_quantity: null,
    quantity: '2',
    price: 1.45,
    pack: { count: 1, content: null, unit: null, container: 'brik' },
  })
  expect(container.querySelector('.item-card__meta')).toHaveTextContent(
    '2 UD · BRIK',
  )
  expect(container.querySelector('.item-card__amount-unit')).toHaveTextContent(
    '1,45 €/UD',
  )
})

describe('row gestures, undo state, and accessibility', () => {
  test('long-pressing the row calls onOpenMenu without opening the ficha', () => {
    vi.useFakeTimers()
    try {
      const onOpenMenu = vi.fn()
      const onOpenActions = vi.fn()
      const { container } = renderCard(BASE_ITEM, { onOpenMenu, onOpenActions })
      const row = container.querySelector('.item-card')!
      const body = screen.getByRole('button', { name: /leche entera/i })

      fireEvent(
        body,
        new PointerEvent('pointerdown', {
          pointerId: 1,
          clientX: 100,
          clientY: 100,
          pointerType: 'touch',
          bubbles: true,
        }),
      )
      act(() => {
        vi.advanceTimersByTime(LONG_PRESS_MS)
      })
      fireEvent(
        body,
        new PointerEvent('pointerup', {
          pointerId: 1,
          clientX: 100,
          clientY: 100,
          pointerType: 'touch',
          bubbles: true,
        }),
      )
      fireEvent.click(body)

      expect(onOpenMenu).toHaveBeenCalledWith('i1')
      expect(onOpenActions).not.toHaveBeenCalled()
      expect(row).toHaveClass('item-card--pressable')
    } finally {
      vi.useRealTimers()
    }
  })

  test('swiping the row past threshold calls onDelete', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => DOMRect.fromRect({ width: 320, height: 56 }),
    )
    HTMLElement.prototype.setPointerCapture = vi.fn()
    try {
      const onDelete = vi.fn()
      const { container } = renderCard(BASE_ITEM, { onDelete })
      const row = container.querySelector('.item-card')!

      act(() => {
        fireEvent(
          row,
          new PointerEvent('pointerdown', {
            pointerId: 1,
            clientX: 200,
            clientY: 100,
            bubbles: true,
          }),
        )
        fireEvent(
          row,
          new PointerEvent('pointermove', {
            pointerId: 1,
            clientX: 90,
            clientY: 100,
            bubbles: true,
          }),
        )
        fireEvent(
          row,
          new PointerEvent('pointerup', {
            pointerId: 1,
            clientX: 90,
            clientY: 100,
            bubbles: true,
          }),
        )
      })
      fireEvent.transitionEnd(row)

      expect(onDelete).toHaveBeenCalledWith('i1')
    } finally {
      vi.restoreAllMocks()
      Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture')
    }
  })

  test('pendingDelete replaces the row with item name, «Deshacer», and focuses it when requested', () => {
    const onUndoDelete = vi.fn()
    const onUndoFocused = vi.fn()
    const { container } = renderCard(BASE_ITEM, {
      pendingDelete: true,
      onUndoDelete,
      autoFocusUndo: true,
      onUndoFocused,
    })

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(container.querySelector('.item-card__undo-msg')).toHaveTextContent(
      'Has eliminado Leche Entera.',
    )
    const undoBtn = screen.getByRole('button', {
      name: /deshacer eliminación de leche entera/i,
    })
    expect(undoBtn).toHaveTextContent('Deshacer')
    expect(undoBtn).toHaveFocus()
    expect(onUndoFocused).toHaveBeenCalledTimes(1)
    fireEvent.click(undoBtn)
    expect(onUndoDelete).toHaveBeenCalledWith('i1')
  })

  test('collapsingDelete applies the collapse modifier and hides the row from interaction', () => {
    const { container } = renderCard(BASE_ITEM, { collapsingDelete: true })
    const wrap = container.querySelector('.item-card-undo-wrap')
    expect(wrap).toHaveClass('item-card-undo-wrap--collapsing')
    expect(wrap).toHaveAttribute('aria-hidden', 'true')
    expect(container.querySelector('.item-card--undo')).toHaveAttribute('inert')
  })

  test('animates the row back in when pendingDelete is undone', () => {
    const { container, rerender } = renderCard(BASE_ITEM, {
      pendingDelete: true,
    })

    rerender(
      <ItemCard
        item={BASE_ITEM}
        onTogglePurchased={() => {}}
        onOpenActions={() => {}}
        pendingDelete={false}
      />,
    )
    const row = container.querySelector('.item-card')!
    expect(row).toHaveClass('item-card--restoring')

    fireEvent.animationEnd(row)
    expect(row).not.toHaveClass('item-card--restoring')
  })

  test('touch tap on «Deshacer» triggers undo on pointerup without double-firing on click', () => {
    const onUndoDelete = vi.fn()
    renderCard(BASE_ITEM, { pendingDelete: true, onUndoDelete })
    const undoBtn = screen.getByRole('button', {
      name: /deshacer eliminación de leche entera/i,
    })

    fireEvent(
      undoBtn,
      new PointerEvent('pointerdown', {
        pointerId: 3,
        clientX: 250,
        clientY: 20,
        pointerType: 'touch',
        bubbles: true,
      }),
    )
    fireEvent(
      undoBtn,
      new PointerEvent('pointerup', {
        pointerId: 3,
        clientX: 252,
        clientY: 21,
        pointerType: 'touch',
        bubbles: true,
      }),
    )
    expect(onUndoDelete).toHaveBeenCalledTimes(1)
    expect(onUndoDelete).toHaveBeenCalledWith('i1')

    fireEvent.click(undoBtn)
    expect(onUndoDelete).toHaveBeenCalledTimes(1)
  })

  test('a subsequent click on «Deshacer» still works after an earlier touch tap unmounted the button', () => {
    const onUndoDelete = vi.fn()
    const { rerender } = renderCard(BASE_ITEM, {
      pendingDelete: true,
      onUndoDelete,
    })
    const firstUndoBtn = screen.getByRole('button', {
      name: /deshacer eliminación de leche entera/i,
    })

    fireEvent(
      firstUndoBtn,
      new PointerEvent('pointerdown', {
        pointerId: 3,
        clientX: 250,
        clientY: 20,
        pointerType: 'touch',
        bubbles: true,
      }),
    )
    fireEvent(
      firstUndoBtn,
      new PointerEvent('pointerup', {
        pointerId: 3,
        clientX: 251,
        clientY: 20,
        pointerType: 'touch',
        bubbles: true,
      }),
    )
    expect(onUndoDelete).toHaveBeenCalledTimes(1)

    rerender(
      <ItemCard
        item={BASE_ITEM}
        onTogglePurchased={() => {}}
        onOpenActions={() => {}}
        pendingDelete={false}
        onUndoDelete={onUndoDelete}
      />,
    )
    rerender(
      <ItemCard
        item={BASE_ITEM}
        onTogglePurchased={() => {}}
        onOpenActions={() => {}}
        pendingDelete
        onUndoDelete={onUndoDelete}
      />,
    )

    fireEvent.click(
      screen.getByRole('button', {
        name: /deshacer eliminación de leche entera/i,
      }),
    )
    expect(onUndoDelete).toHaveBeenCalledTimes(2)
  })

  test('swiping the undo row past threshold calls onUndoDelete', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => DOMRect.fromRect({ width: 320, height: 56 }),
    )
    HTMLElement.prototype.setPointerCapture = vi.fn()
    try {
      const onUndoDelete = vi.fn()
      const { container } = renderCard(BASE_ITEM, {
        pendingDelete: true,
        onUndoDelete,
      })
      const row = container.querySelector('.item-card--undo')!

      act(() => {
        fireEvent(
          row,
          new PointerEvent('pointerdown', {
            pointerId: 4,
            clientX: 100,
            clientY: 20,
            bubbles: true,
          }),
        )
        fireEvent(
          row,
          new PointerEvent('pointermove', {
            pointerId: 4,
            clientX: 220,
            clientY: 20,
            bubbles: true,
          }),
        )
        fireEvent(
          row,
          new PointerEvent('pointerup', {
            pointerId: 4,
            clientX: 220,
            clientY: 20,
            bubbles: true,
          }),
        )
      })
      fireEvent.transitionEnd(row)

      expect(onUndoDelete).toHaveBeenCalledWith('i1')
    } finally {
      vi.restoreAllMocks()
      Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture')
    }
  })

  test('exposes row actions to screen readers and keyboard via button and ContextMenu key', () => {
    const onOpenMenu = vi.fn()
    const { container } = renderCard(BASE_ITEM, { onOpenMenu })

    fireEvent.click(screen.getByRole('button', { name: 'Más opciones' }))
    expect(onOpenMenu).toHaveBeenCalledTimes(1)
    expect(onOpenMenu).toHaveBeenCalledWith('i1')

    const row = container.querySelector('.item-card')!
    fireEvent.keyDown(row, { key: 'ContextMenu' })
    expect(onOpenMenu).toHaveBeenCalledTimes(2)

    fireEvent.keyDown(row, { key: 'F10', shiftKey: true })
    expect(onOpenMenu).toHaveBeenCalledTimes(3)
  })
})
