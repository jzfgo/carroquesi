import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { SmartSearchPill } from './SmartSearchPill'

describe('SmartSearchPill', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  test('shows the query and focuses the field on mount', () => {
    render(
      <SmartSearchPill query="leche" onChange={() => {}} onClose={() => {}} />,
    )
    const input = screen.getByLabelText(
      'Buscar en la lista',
    ) as HTMLInputElement
    expect(input.value).toBe('leche')
    expect(input).toHaveFocus()
  })

  test('typing calls onChange with the value', () => {
    const onChange = vi.fn()
    render(<SmartSearchPill query="" onChange={onChange} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Buscar en la lista'), {
      target: { value: '@mercadona leche' },
    })
    expect(onChange).toHaveBeenCalledWith('@mercadona leche')
  })

  test('clicking the clear mark animates out before calling onClose once', () => {
    vi.useFakeTimers()
    const onClose = vi.fn()
    render(
      <SmartSearchPill query="leche" onChange={() => {}} onClose={onClose} />,
    )
    const clear = screen.getByRole('button', { name: /cerrar búsqueda/i })
    fireEvent.click(clear)
    fireEvent.click(clear)
    expect(screen.getByRole('search')).toHaveClass('search-pill--closing')
    expect(onClose).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(120)
    })
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('pressing Escape animates out before calling onClose', () => {
    vi.useFakeTimers()
    const onClose = vi.fn()
    render(
      <SmartSearchPill query="leche" onChange={() => {}} onClose={onClose} />,
    )
    fireEvent.keyDown(screen.getByLabelText('Buscar en la lista'), {
      key: 'Escape',
    })
    expect(screen.getByRole('search')).toHaveClass('search-pill--closing')
    expect(onClose).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(120)
    })
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('closes immediately under reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          matches: query === '(prefers-reduced-motion: reduce)',
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as MediaQueryList,
    )
    const onClose = vi.fn()
    render(
      <SmartSearchPill query="leche" onChange={() => {}} onClose={onClose} />,
    )
    fireEvent.click(screen.getByRole('button', { name: /cerrar búsqueda/i }))
    expect(onClose).toHaveBeenCalledOnce()
  })
})
