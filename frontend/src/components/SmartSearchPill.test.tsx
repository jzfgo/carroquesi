import { fireEvent, render, screen } from '@testing-library/react'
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
    const onClose = vi.fn()
    render(
      <SmartSearchPill query="leche" onChange={() => {}} onClose={onClose} />,
    )
    const clear = screen.getByRole('button', { name: /cerrar búsqueda/i })
    fireEvent.click(clear)
    fireEvent.click(clear)
    expect(screen.getByRole('search')).toHaveClass('search-pill--closing')
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.animationEnd(screen.getByRole('search'))
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('pressing Escape animates out before calling onClose', () => {
    const onClose = vi.fn()
    render(
      <SmartSearchPill query="leche" onChange={() => {}} onClose={onClose} />,
    )
    fireEvent.keyDown(screen.getByLabelText('Buscar en la lista'), {
      key: 'Escape',
    })
    expect(screen.getByRole('search')).toHaveClass('search-pill--closing')
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.animationEnd(screen.getByRole('search'))
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('the field stops taking keystrokes while the pill closes', () => {
    render(
      <SmartSearchPill query="leche" onChange={() => {}} onClose={() => {}} />,
    )
    const input = screen.getByLabelText('Buscar en la lista')
    expect(input).not.toHaveAttribute('readonly')
    fireEvent.click(screen.getByRole('button', { name: /cerrar búsqueda/i }))
    expect(input).toHaveAttribute('readonly')
  })

  test('an animation ending before the close does not close the pill', () => {
    const onClose = vi.fn()
    render(
      <SmartSearchPill query="leche" onChange={() => {}} onClose={onClose} />,
    )
    fireEvent.animationEnd(screen.getByRole('search'))
    expect(onClose).not.toHaveBeenCalled()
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
