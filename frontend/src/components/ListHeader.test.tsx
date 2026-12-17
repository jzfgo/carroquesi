import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { ListHeader } from './ListHeader'

const baseProps = {
  title: 'Semana',
  emoji: '🥑',
  onMenuOpen: vi.fn(),
}

test('renders the title with its emoji, search and menu', () => {
  const onSearch = vi.fn()
  render(<ListHeader {...baseProps} onSearch={onSearch} />)
  expect(screen.getByRole('heading', { name: /Semana/ })).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('Buscar en la lista'))
  expect(onSearch).toHaveBeenCalledOnce()
  expect(screen.getByLabelText('Abrir menú')).toBeInTheDocument()
})

test('the search slot takes the whole header: back, title and actions give way', () => {
  const onBack = vi.fn()
  render(
    <ListHeader
      {...baseProps}
      onBack={onBack}
      onSearch={vi.fn()}
      searchSlot={<div data-testid="pill" />}
    />,
  )
  expect(screen.getByTestId('pill')).toBeInTheDocument()
  expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Buscar en la lista')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Abrir menú')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Volver a las listas')).not.toBeInTheDocument()
})

test('closing the search slot returns focus to the search button', () => {
  const onSearch = vi.fn()
  const { rerender } = render(
    <ListHeader
      {...baseProps}
      onBack={vi.fn()}
      onSearch={onSearch}
      searchSlot={<div data-testid="pill" />}
    />,
  )
  rerender(<ListHeader {...baseProps} onBack={vi.fn()} onSearch={onSearch} />)
  expect(screen.getByLabelText('Buscar en la lista')).toHaveFocus()
})

test('closing the search slot focuses the menu when the search button is gone', () => {
  const { rerender } = render(
    <ListHeader
      {...baseProps}
      onSearch={vi.fn()}
      searchSlot={<div data-testid="pill" />}
    />,
  )
  rerender(<ListHeader {...baseProps} />)
  expect(screen.getByLabelText('Abrir menú')).toHaveFocus()
})

test('mounting without search does not steal focus to the search button', () => {
  render(<ListHeader {...baseProps} onSearch={vi.fn()} />)
  expect(screen.getByLabelText('Buscar en la lista')).not.toHaveFocus()
})

test('back is an arrow alone, named for where it goes', () => {
  const onBack = vi.fn()
  render(<ListHeader {...baseProps} onBack={onBack} />)
  const back = screen.getByRole('button', { name: 'Volver a las listas' })
  expect(back.textContent).toBe('')
  expect(back.querySelector('svg')).toBeInTheDocument()
  fireEvent.click(back)
  expect(onBack).toHaveBeenCalledOnce()
})

test('header icons share the 20px size', () => {
  render(<ListHeader {...baseProps} onBack={vi.fn()} onSearch={vi.fn()} />)
  for (const name of [
    'Volver a las listas',
    'Buscar en la lista',
    'Abrir menú',
  ]) {
    const svg = screen.getByRole('button', { name }).querySelector('svg')
    expect(svg).toHaveAttribute('width', '20')
    expect(svg).toHaveAttribute('height', '20')
  }
})
