import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { ListItem } from '../types'
import { ItemActionSheet } from './ItemActionSheet'

const BASE_ITEM: ListItem = {
  id: 'i1',
  list_id: 'l1',
  name: 'Leche Entera',
  quantity: '2',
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
  added_by: 'u1',
  created_at: '',
  updated_at: '',
}

test('shows the item name and only «Eliminar» on a pending item', () => {
  render(
    <ItemActionSheet
      item={BASE_ITEM}
      onRebuy={vi.fn()}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  )

  expect(
    screen.getByRole('dialog', { name: 'Leche Entera' }),
  ).toBeInTheDocument()
  expect(screen.getByText('Leche Entera')).toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Volver a comprar' }),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Eliminar' })).toBeInTheDocument()
})

test('shows both «Volver a comprar» and «Eliminar» on a purchased item', () => {
  const onRebuy = vi.fn()
  const onClose = vi.fn()
  render(
    <ItemActionSheet
      item={{ ...BASE_ITEM, purchased: true }}
      onRebuy={onRebuy}
      onDelete={vi.fn()}
      onClose={onClose}
    />,
  )

  const rebuy = screen.getByRole('button', { name: 'Volver a comprar' })
  expect(rebuy).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Eliminar' })).toBeInTheDocument()

  fireEvent.click(rebuy)
  expect(onRebuy).toHaveBeenCalledTimes(1)
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('tapping «Eliminar» calls onDelete and closes without confirmation', () => {
  const onDelete = vi.fn()
  const onClose = vi.fn()
  render(
    <ItemActionSheet item={BASE_ITEM} onDelete={onDelete} onClose={onClose} />,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }))
  expect(onDelete).toHaveBeenCalledTimes(1)
  expect(onClose).toHaveBeenCalledTimes(1)
})
