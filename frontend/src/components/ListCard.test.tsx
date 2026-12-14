import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ApiList } from '../types'
import { ListCard } from './ListCard'

const makeList = (overrides: Partial<ApiList> = {}): ApiList => ({
  id: 'l1',
  name: 'Mercado semanal',
  emoji: '🛒',
  owner_id: 'u1',
  created_at: '2026-01-01T12:00:00Z',
  updated_at: new Date(2026, 10, 19, 12).toISOString(),
  item_count: 8,
  purchased_count: 3,
  cart_count: 0,
  members: [],
  is_default: false,
  ...overrides,
})

describe('ListCard', () => {
  it('is one button named by the list, its emoji hidden', () => {
    render(<ListCard list={makeList()} onClick={vi.fn()} />)
    expect(
      screen.getByRole('button', { name: 'Mercado semanal, 19 nov' }),
    ).toBeInTheDocument()
  })

  it('opens the list on tap', () => {
    const onClick = vi.fn()
    render(<ListCard list={makeList()} onClick={onClick} />)
    fireEvent.click(screen.getByRole('button'))
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('marks the default list with a star and says so to a screen reader', () => {
    const { container } = render(
      <ListCard list={makeList({ is_default: true })} onClick={vi.fn()} />,
    )
    expect(container.querySelector('.list-card__default-star')).not.toBeNull()
    expect(screen.getByRole('button')).toHaveAccessibleName(
      'Mercado semanal, lista predeterminada, 19 nov',
    )
  })

  it('shows no star on another list', () => {
    const { container } = render(
      <ListCard list={makeList()} onClick={vi.fn()} />,
    )
    expect(container.querySelector('.list-card__default-star')).toBeNull()
  })
})
