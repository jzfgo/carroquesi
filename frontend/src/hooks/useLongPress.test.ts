import { act, fireEvent, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { LONG_PRESS_MS, useLongPress } from './useLongPress'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function Target({
  onLongPress,
  onClick,
  disabled,
  delay,
}: {
  onLongPress: () => void
  onClick?: () => void
  disabled?: boolean
  delay?: number
}) {
  const { handlers } = useLongPress(onLongPress, { disabled, delay })
  return createElement('div', {
    'data-testid': 'target',
    onClick,
    ...handlers,
  })
}

function pointer(
  el: Element,
  type: string,
  opts: Partial<PointerEventInit> = {},
) {
  fireEvent(
    el,
    new PointerEvent(type, {
      pointerId: 1,
      button: 0,
      clientX: 100,
      clientY: 100,
      pointerType: 'touch',
      bubbles: true,
      ...opts,
    }),
  )
}

test('holding for the delay fires onLongPress and suppresses the trailing click', () => {
  const onLongPress = vi.fn()
  const onClick = vi.fn()
  const { getByTestId } = render(
    createElement(Target, { onLongPress, onClick }),
  )
  const el = getByTestId('target')

  pointer(el, 'pointerdown')
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS - 1)
  })
  expect(onLongPress).not.toHaveBeenCalled()

  act(() => {
    vi.advanceTimersByTime(1)
  })
  expect(onLongPress).toHaveBeenCalledTimes(1)

  pointer(el, 'pointerup')
  fireEvent.click(el)
  expect(onClick).not.toHaveBeenCalled()

  fireEvent.click(el)
  expect(onClick).toHaveBeenCalledTimes(1)
})

test('a quick tap cancels before the delay and lets the click through', () => {
  const onLongPress = vi.fn()
  const onClick = vi.fn()
  const { getByTestId } = render(
    createElement(Target, { onLongPress, onClick }),
  )
  const el = getByTestId('target')

  pointer(el, 'pointerdown')
  act(() => {
    vi.advanceTimersByTime(150)
  })
  pointer(el, 'pointerup')
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS)
  })
  fireEvent.click(el)

  expect(onLongPress).not.toHaveBeenCalled()
  expect(onClick).toHaveBeenCalledTimes(1)
})

test('moving beyond the slop cancels the long press', () => {
  const onLongPress = vi.fn()
  const { getByTestId } = render(createElement(Target, { onLongPress }))
  const el = getByTestId('target')

  pointer(el, 'pointerdown', { clientX: 100, clientY: 100 })
  pointer(el, 'pointermove', { clientX: 108, clientY: 100 })
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS)
  })
  expect(onLongPress).not.toHaveBeenCalled()
})

test('small jitter within the slop keeps the long press alive', () => {
  const onLongPress = vi.fn()
  const { getByTestId } = render(createElement(Target, { onLongPress }))
  const el = getByTestId('target')

  pointer(el, 'pointerdown', { clientX: 100, clientY: 100 })
  pointer(el, 'pointermove', { clientX: 107, clientY: 107 })
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS)
  })
  expect(onLongPress).toHaveBeenCalledTimes(1)
})

test('vertical movement beyond the slop cancels the long press', () => {
  const onLongPress = vi.fn()
  const { getByTestId } = render(createElement(Target, { onLongPress }))
  const el = getByTestId('target')

  pointer(el, 'pointerdown', { clientX: 100, clientY: 100 })
  pointer(el, 'pointermove', { clientX: 100, clientY: 108 })
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS)
  })
  expect(onLongPress).not.toHaveBeenCalled()
})

test('ignores secondary mouse buttons', () => {
  const onLongPress = vi.fn()
  const { getByTestId } = render(createElement(Target, { onLongPress }))
  const el = getByTestId('target')

  pointer(el, 'pointerdown', { button: 2, pointerType: 'mouse' })
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS)
  })
  expect(onLongPress).not.toHaveBeenCalled()
})

test('ignores moves and ups from another pointerId', () => {
  const onLongPress = vi.fn()
  const { getByTestId } = render(createElement(Target, { onLongPress }))
  const el = getByTestId('target')

  pointer(el, 'pointerdown', { pointerId: 1 })
  pointer(el, 'pointermove', { pointerId: 2, clientX: 250 })
  pointer(el, 'pointerup', { pointerId: 2 })
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS)
  })
  expect(onLongPress).toHaveBeenCalledTimes(1)
})

test('pointercancel clears the timer and does not suppress later clicks', () => {
  const onLongPress = vi.fn()
  const onClick = vi.fn()
  const { getByTestId } = render(
    createElement(Target, { onLongPress, onClick }),
  )
  const el = getByTestId('target')

  pointer(el, 'pointerdown')
  pointer(el, 'pointercancel')
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS)
  })
  fireEvent.click(el)

  expect(onLongPress).not.toHaveBeenCalled()
  expect(onClick).toHaveBeenCalledTimes(1)
})

test('suppresses native contextmenu during touch press and after firing, but not on desktop mouse', () => {
  const onLongPress = vi.fn()
  const { getByTestId } = render(createElement(Target, { onLongPress }))
  const el = getByTestId('target')

  pointer(el, 'pointerdown', { pointerType: 'touch' })
  const touchMenu = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
  })
  el.dispatchEvent(touchMenu)
  expect(touchMenu.defaultPrevented).toBe(true)

  pointer(el, 'pointerup', { pointerType: 'touch' })
  const mouseMenu = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
  })
  el.dispatchEvent(mouseMenu)
  expect(mouseMenu.defaultPrevented).toBe(false)
})

test('disabled prevents firing and clears any pending timer', () => {
  const onLongPress = vi.fn()
  const { getByTestId, rerender } = render(
    createElement(Target, { onLongPress, disabled: false }),
  )
  const el = getByTestId('target')

  pointer(el, 'pointerdown')
  rerender(createElement(Target, { onLongPress, disabled: true }))
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS)
  })
  expect(onLongPress).not.toHaveBeenCalled()

  pointer(el, 'pointerdown')
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS)
  })
  expect(onLongPress).not.toHaveBeenCalled()
})

test('unmounting clears a pending timer', () => {
  const onLongPress = vi.fn()
  const { getByTestId, unmount } = render(
    createElement(Target, { onLongPress }),
  )
  const el = getByTestId('target')

  pointer(el, 'pointerdown')
  unmount()
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MS)
  })
  expect(onLongPress).not.toHaveBeenCalled()
})
