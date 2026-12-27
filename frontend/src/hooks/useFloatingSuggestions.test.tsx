import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useFloatingSuggestions } from './useFloatingSuggestions'

function Harness({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { anchorRef, listRef } = useFloatingSuggestions(open, onClose)
  return (
    <>
      <div data-testid="scrim" />
      <div role="dialog">
        <button>Hecho</button>
        <div ref={anchorRef} data-testid="anchor">
          {open && <div ref={listRef} data-testid="list" />}
        </div>
      </div>
    </>
  )
}

const onDocumentClick = vi.fn()

function setUp(top = 300) {
  document.addEventListener('click', onDocumentClick)
  const box = { top, left: 16, width: 328 }
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => box as DOMRect,
  )
  window.innerHeight = 640
  const onClose = vi.fn()
  const view = render(<Harness open onClose={onClose} />)
  return { box, onClose, ...view }
}

const list = () => screen.getByTestId('list')
const tap = (el: HTMLElement) => {
  fireEvent.pointerDown(el)
  fireEvent.click(el)
}

afterEach(() => {
  document.removeEventListener('click', onDocumentClick)
  onDocumentClick.mockReset()
  vi.restoreAllMocks()
})

test('the list sits above the field and takes at most the free height', () => {
  setUp()
  expect(list()).toHaveStyle({
    left: '16px',
    width: '328px',
    bottom: '344px',
    maxHeight: '288px',
  })
})

test('a field at the top of the screen never gives a negative height', () => {
  setUp(5)
  expect(list()).toHaveStyle({ maxHeight: '0px' })
})

test('the list follows the field on scroll and resize while it is open', () => {
  const { box, onClose, rerender } = setUp()
  box.top = 200
  fireEvent.scroll(screen.getByRole('dialog'))
  expect(list()).toHaveStyle({ bottom: '444px', maxHeight: '188px' })
  box.top = 100
  fireEvent(window, new Event('resize'))
  expect(list()).toHaveStyle({ bottom: '544px', maxHeight: '88px' })

  const closed = list()
  rerender(<Harness open={false} onClose={onClose} />)
  box.top = 300
  fireEvent.scroll(screen.getByRole('dialog'))
  fireEvent(window, new Event('resize'))
  expect(closed.style.bottom).toBe('544px')
})

test('a tap on the scrim closes the list and only that click is stopped', () => {
  const { onClose, rerender } = setUp()
  tap(screen.getByTestId('scrim'))
  expect(onClose).toHaveBeenCalledOnce()
  expect(onDocumentClick).not.toHaveBeenCalled()

  rerender(<Harness open={false} onClose={onClose} />)
  tap(screen.getByTestId('scrim'))
  expect(onClose).toHaveBeenCalledOnce()
  expect(onDocumentClick).toHaveBeenCalledOnce()
})

test('a drag on the scrim does not stop the next tap', () => {
  const { onClose, rerender } = setUp()
  fireEvent.pointerDown(screen.getByTestId('scrim'))
  rerender(<Harness open={false} onClose={onClose} />)
  tap(screen.getByTestId('scrim'))
  expect(onDocumentClick).toHaveBeenCalledOnce()
})

test('a tap elsewhere in the sheet closes the list and still acts', () => {
  const { onClose } = setUp()
  tap(screen.getByRole('button', { name: 'Hecho' }))
  expect(onClose).toHaveBeenCalledOnce()
  expect(onDocumentClick).toHaveBeenCalledOnce()
})

test('a tap on the list or the field leaves it open', () => {
  const { onClose } = setUp()
  tap(list())
  tap(screen.getByTestId('anchor'))
  expect(onClose).not.toHaveBeenCalled()
})

test('a tap calls the latest close', () => {
  const { onClose, rerender } = setUp()
  const latest = vi.fn()
  rerender(<Harness open onClose={latest} />)
  tap(screen.getByTestId('scrim'))
  expect(onClose).not.toHaveBeenCalled()
  expect(latest).toHaveBeenCalledOnce()
})

test('the list follows the field when a render moves it', () => {
  const { box, onClose, rerender } = setUp()
  box.top = 250
  rerender(<Harness open onClose={onClose} />)
  expect(list()).toHaveStyle({ bottom: '394px', maxHeight: '238px' })
})

test('a browser without the Popover API still places the list', () => {
  const { showPopover } = HTMLElement.prototype
  Reflect.deleteProperty(HTMLElement.prototype, 'showPopover')
  try {
    setUp()
    expect(list()).toHaveStyle({ bottom: '344px' })
  } finally {
    HTMLElement.prototype.showPopover = showPopover
  }
})
