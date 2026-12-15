import { act, fireEvent, render } from '@testing-library/react'
import { createElement } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { useSwipeToDismissRow } from './useSwipeToDismissRow'

let rowWidth = 320

beforeEach(() => {
  rowWidth = 320
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => DOMRect.fromRect({ width: rowWidth, height: 56 }),
  )
  HTMLElement.prototype.setPointerCapture = vi.fn()
  return () => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture')
  }
})

function Row({ onDismiss }: { onDismiss: () => void }) {
  const { handlers, style, dismissing } = useSwipeToDismissRow(onDismiss)
  return createElement('div', {
    'data-testid': 'row',
    'data-dismissing': dismissing,
    style,
    ...handlers,
  })
}

function pointer(el: Element, type: string, x: number, y: number) {
  fireEvent(
    el,
    new PointerEvent(type, {
      pointerId: 1,
      clientX: x,
      clientY: y,
      bubbles: true,
    }),
  )
}

test('a past-threshold horizontal swipe commits and calls onDismiss', () => {
  const onDismiss = vi.fn()
  const { getByTestId } = render(createElement(Row, { onDismiss }))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 90, 102)
    pointer(row, 'pointerup', 90, 102)
  })

  expect(row.dataset.dismissing).toBe('true')
  expect(row.style.transform).toBe('translateX(-100%)')
  expect(row.setPointerCapture).toHaveBeenCalledWith(1)
  expect(onDismiss).not.toHaveBeenCalled()

  fireEvent.transitionEnd(row)
  expect(onDismiss).toHaveBeenCalledTimes(1)
})

test('a short horizontal swipe snaps back without dismissing', () => {
  const onDismiss = vi.fn()
  const { getByTestId } = render(createElement(Row, { onDismiss }))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 170, 100)
    pointer(row, 'pointerup', 170, 100)
  })

  expect(row.dataset.dismissing).toBe('false')
  expect(row.style.transform).toBe('')
  expect(onDismiss).not.toHaveBeenCalled()
})

test('a dominantly vertical move never dismisses (list keeps scrolling)', () => {
  const onDismiss = vi.fn()
  const { getByTestId } = render(createElement(Row, { onDismiss }))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 210, 200)
    pointer(row, 'pointerup', 210, 260)
  })

  expect(row.dataset.dismissing).toBe('false')
  expect(row.style.transform).toBe('')
  expect(onDismiss).not.toHaveBeenCalled()
})

test('a completed swipe suppresses the trailing click (no accidental accept)', () => {
  const onDismiss = vi.fn()
  const onClick = vi.fn()
  function ClickableRow() {
    const { handlers, style } = useSwipeToDismissRow(onDismiss)
    return createElement('div', {
      'data-testid': 'row',
      style,
      onClick,
      ...handlers,
    })
  }
  const { getByTestId } = render(createElement(ClickableRow))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 90, 102)
    pointer(row, 'pointerup', 90, 102)
  })
  fireEvent.click(row)

  expect(onClick).not.toHaveBeenCalled()
})

test('a narrow row dismisses at 40% of its width', () => {
  rowWidth = 200
  const onDismiss = vi.fn()
  const { getByTestId } = render(createElement(Row, { onDismiss }))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 120, 100)
    pointer(row, 'pointerup', 120, 100)
  })

  expect(row.dataset.dismissing).toBe('true')
})

test('a narrow row snaps back just short of 40% of its width', () => {
  rowWidth = 200
  const onDismiss = vi.fn()
  const { getByTestId } = render(createElement(Row, { onDismiss }))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 121, 100)
    pointer(row, 'pointerup', 121, 100)
  })

  expect(row.dataset.dismissing).toBe('false')
})

test('a wide row never needs more than 96px', () => {
  rowWidth = 1000
  const onDismiss = vi.fn()
  const { getByTestId } = render(createElement(Row, { onDismiss }))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 104, 100)
    pointer(row, 'pointerup', 104, 100)
  })

  expect(row.dataset.dismissing).toBe('true')
})

test('under reduced motion a past-threshold swipe dismisses with no slide to wait for', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
    })),
  )
  const onDismiss = vi.fn()
  const { getByTestId } = render(createElement(Row, { onDismiss }))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 90, 102)
    pointer(row, 'pointerup', 90, 102)
  })

  expect(onDismiss).toHaveBeenCalledTimes(1)
})

test('disabled prevents dragging and clears swipe styles', () => {
  const onDismiss = vi.fn()
  function DisabledRow() {
    const { handlers, style, dismissing } = useSwipeToDismissRow(onDismiss, {
      disabled: true,
    })
    return createElement('div', {
      'data-testid': 'row',
      'data-dismissing': dismissing,
      style,
      ...handlers,
    })
  }
  const { getByTestId } = render(createElement(DisabledRow))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 80, 100)
    pointer(row, 'pointerup', 80, 100)
  })

  expect(row.dataset.dismissing).toBe('false')
  expect(row.style.transform).toBe('')
  expect(row.style.touchAction).toBe('')
  expect(onDismiss).not.toHaveBeenCalled()
})

test('resetOnDismiss returns the row to idle right after calling onDismiss', () => {
  const onDismiss = vi.fn()
  function ResetRow() {
    const { handlers, style, dismissing } = useSwipeToDismissRow(onDismiss, {
      resetOnDismiss: true,
    })
    return createElement('div', {
      'data-testid': 'row',
      'data-dismissing': dismissing,
      style,
      ...handlers,
    })
  }
  const { getByTestId } = render(createElement(ResetRow))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 90, 102)
    pointer(row, 'pointerup', 90, 102)
  })
  expect(row.dataset.dismissing).toBe('true')

  fireEvent.transitionEnd(row)
  expect(onDismiss).toHaveBeenCalledTimes(1)
  expect(row.dataset.dismissing).toBe('false')
  expect(row.style.transform).toBe('')
})

test('resetOnDismiss stays idle under reduced motion', () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
    })),
  )
  const onDismiss = vi.fn()
  function ResetRow() {
    const { handlers, style, dismissing } = useSwipeToDismissRow(onDismiss, {
      resetOnDismiss: true,
    })
    return createElement('div', {
      'data-testid': 'row',
      'data-dismissing': dismissing,
      style,
      ...handlers,
    })
  }
  const { getByTestId } = render(createElement(ResetRow))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 90, 102)
    pointer(row, 'pointerup', 90, 102)
  })

  expect(onDismiss).toHaveBeenCalledTimes(1)
  expect(row.dataset.dismissing).toBe('false')
  expect(row.style.transform).toBe('')
})

test('ignores secondary mouse button and child transitionend events', () => {
  const onDismiss = vi.fn()
  function RowWithChild() {
    const { handlers, style, dismissing } = useSwipeToDismissRow(onDismiss)
    return createElement(
      'div',
      {
        'data-testid': 'row',
        'data-dismissing': dismissing,
        style,
        ...handlers,
      },
      createElement('span', { 'data-testid': 'child' }),
    )
  }
  const { getByTestId } = render(createElement(RowWithChild))
  const row = getByTestId('row')
  const child = getByTestId('child')

  act(() => {
    fireEvent(
      row,
      new PointerEvent('pointerdown', {
        pointerId: 1,
        button: 2,
        clientX: 200,
        clientY: 100,
        bubbles: true,
      }),
    )
    pointer(row, 'pointermove', 90, 100)
    pointer(row, 'pointerup', 90, 100)
  })
  expect(row.dataset.dismissing).toBe('false')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 90, 100)
    pointer(row, 'pointerup', 90, 100)
  })
  fireEvent.transitionEnd(child)
  expect(onDismiss).not.toHaveBeenCalled()
})

test('cancel aborts an active pointer gesture', () => {
  const onDismiss = vi.fn()
  function CancellableRow() {
    const { handlers, style, dismissing, cancel } =
      useSwipeToDismissRow(onDismiss)
    return createElement(
      'div',
      {
        'data-testid': 'row',
        'data-dismissing': dismissing,
        style,
        ...handlers,
      },
      createElement('button', {
        type: 'button',
        'data-testid': 'cancel',
        onClick: cancel,
      }),
    )
  }
  const { getByTestId } = render(createElement(CancellableRow))
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    fireEvent.click(getByTestId('cancel'))
    pointer(row, 'pointermove', 80, 100)
    pointer(row, 'pointerup', 80, 100)
  })

  expect(row.dataset.dismissing).toBe('false')
  expect(onDismiss).not.toHaveBeenCalled()
})

test('disabling mid-dismiss resets the row back to idle when re-enabled', () => {
  const onDismiss = vi.fn()
  function ToggleableRow({ disabled }: { disabled: boolean }) {
    const { handlers, style, dismissing } = useSwipeToDismissRow(onDismiss, {
      disabled,
      resetOnDismiss: true,
    })
    return createElement('div', {
      'data-testid': 'row',
      'data-dismissing': dismissing,
      style,
      ...handlers,
    })
  }
  const { getByTestId, rerender } = render(
    createElement(ToggleableRow, { disabled: false }),
  )
  const row = getByTestId('row')

  act(() => {
    pointer(row, 'pointerdown', 200, 100)
    pointer(row, 'pointermove', 90, 100)
    pointer(row, 'pointerup', 90, 100)
  })
  expect(row.dataset.dismissing).toBe('true')

  rerender(createElement(ToggleableRow, { disabled: true }))
  rerender(createElement(ToggleableRow, { disabled: false }))

  expect(row.dataset.dismissing).toBe('false')
  expect(row.style.transform).toBe('')
  expect(onDismiss).not.toHaveBeenCalled()
})
