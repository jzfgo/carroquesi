import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Sheet, type SheetHandle } from './Sheet'

function stubExitDuration(duration: string) {
  vi.stubGlobal(
    'getComputedStyle',
    vi.fn(
      () =>
        ({
          transitionDuration: duration,
          getPropertyValue: () => '',
        }) as unknown as CSSStyleDeclaration,
    ),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.body.style.overflow = ''
})

function panel(): HTMLElement {
  return document.querySelector('.modal-sheet')!
}

describe('Sheet chrome and aria wiring', () => {
  it('renders children inside an aria-modal dialog labelled by `label`', () => {
    render(
      <Sheet label="Opciones" onClose={vi.fn()}>
        <p>contenido</p>
      </Sheet>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Opciones' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText('contenido')).toBeInTheDocument()
  })

  it('supports labelledBy wiring', () => {
    render(
      <Sheet labelledBy="sheet-title" onClose={vi.fn()}>
        <h2 id="sheet-title">Título</h2>
      </Sheet>,
    )
    expect(screen.getByRole('dialog', { name: 'Título' })).toHaveAttribute(
      'aria-labelledby',
      'sheet-title',
    )
  })

  it('passes className through to the panel and portals to document.body', () => {
    render(
      <Sheet label="x" className="list-action-sheet" onClose={vi.fn()}>
        <p>contenido</p>
      </Sheet>,
    )
    const el = document.querySelector('.list-action-sheet')!
    expect(el).toHaveClass('modal-sheet')
    expect(el.parentElement).toBe(document.body)
  })

  it('renders a grabber handle', () => {
    render(
      <Sheet label="x" onClose={vi.fn()}>
        <p>contenido</p>
      </Sheet>,
    )
    expect(document.querySelector('.modal-sheet__handle')).toBeInTheDocument()
  })
})

describe('dismissal', () => {
  it('Escape closes instantly when the exit has no duration (reduced motion)', () => {
    const onClose = vi.fn()
    render(
      <Sheet label="x" onClose={onClose}>
        <p>contenido</p>
      </Sheet>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('scrim click closes', () => {
    const onClose = vi.fn()
    render(
      <Sheet label="x" onClose={onClose}>
        <p>contenido</p>
      </Sheet>,
    )
    fireEvent.click(document.querySelector('.modal-sheet-scrim')!)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('onDismiss overrides dismiss gestures and keeps the sheet open', () => {
    const onClose = vi.fn()
    const onDismiss = vi.fn()
    render(
      <Sheet label="x" onClose={onClose} onDismiss={onDismiss}>
        <p>contenido</p>
      </Sheet>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(document.querySelector('.modal-sheet-scrim')!)
    expect(onDismiss).toHaveBeenCalledTimes(2)
    expect(onClose).not.toHaveBeenCalled()
    expect(panel()).not.toHaveClass('modal-sheet--closing')
  })

  it('ref handle close() runs the same closing path', () => {
    const onClose = vi.fn()
    const ref = { current: null as SheetHandle | null }
    render(
      <Sheet label="x" onClose={onClose} ref={ref}>
        <p>contenido</p>
      </Sheet>,
    )
    ref.current!.close()
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('unsaved work guard', () => {
  function Draft() {
    const [text, setText] = useState('')
    return (
      <input
        aria-label="borrador"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    )
  }

  function escape() {
    fireEvent.keyDown(document, { key: 'Escape' })
  }

  it('asks before Escape or a scrim tap closes a guarded sheet', () => {
    const onClose = vi.fn()
    render(
      <Sheet label="Ficha" onClose={onClose} guard>
        <p>contenido</p>
      </Sheet>,
    )
    escape()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      '¿Descartar los cambios?',
    )
    expect(
      screen.getByRole('button', { name: 'Seguir editando' }),
    ).toHaveFocus()
    expect(screen.queryByText('contenido')).not.toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }))
    fireEvent.click(document.querySelector('.modal-sheet-scrim')!)
    expect(onClose).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: 'Descartar' }),
    ).toBeInTheDocument()
  })

  it('closes on «Descartar»', () => {
    const onClose = vi.fn()
    render(
      <Sheet label="Ficha" onClose={onClose} guard>
        <p>contenido</p>
      </Sheet>,
    )
    escape()
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('a second dismiss keeps editing, with the work intact', () => {
    render(
      <Sheet label="Ficha" onClose={vi.fn()} guard>
        <Draft />
      </Sheet>,
    )
    fireEvent.change(screen.getByLabelText('borrador'), {
      target: { value: 'leche' },
    })
    escape()
    escape()
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Ficha')
    expect(screen.getByLabelText('borrador')).toHaveValue('leche')
    expect(screen.getByLabelText('borrador')).toBeVisible()
  })

  it('snaps a swiped panel back instead of leaving it dragged', () => {
    render(
      <Sheet label="Ficha" onClose={vi.fn()} guard>
        <p>contenido</p>
      </Sheet>,
    )
    const grip = document.querySelector('.modal-sheet__grip')!
    fireEvent.touchStart(grip, { touches: [{ clientY: 0 }] })
    fireEvent.touchMove(grip, { touches: [{ clientY: 400 }] })
    fireEvent.touchEnd(grip, { changedTouches: [{ clientY: 400 }] })
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      '¿Descartar los cambios?',
    )
    expect(panel().style.transform).toBe('')
  })

  it('lets a sub-step go back before it guards', () => {
    const onClose = vi.fn()
    const onDismiss = vi.fn()
    render(
      <Sheet label="Ficha" onClose={onClose} onDismiss={onDismiss} guard>
        <p>contenido</p>
      </Sheet>,
    )
    escape()
    expect(onDismiss).toHaveBeenCalledOnce()
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Ficha')
  })

  it('asks on a guarded sub-step, and «Descartar» goes back instead of closing', () => {
    const onClose = vi.fn()
    const onDismiss = vi.fn()
    render(
      <Sheet label="Ficha" onClose={onClose} onDismiss={onDismiss} stepGuard>
        <p>contenido</p>
      </Sheet>,
    )
    escape()
    expect(onDismiss).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      '¿Descartar los cambios?',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(onDismiss).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Ficha')
  })

  it('keeps Tab inside the two buttons while it asks', () => {
    render(
      <Sheet label="Ficha" onClose={vi.fn()} guard>
        <Draft />
        <button>Guardar</button>
      </Sheet>,
    )
    escape()
    const keep = screen.getByRole('button', { name: 'Seguir editando' })
    const drop = screen.getByRole('button', { name: 'Descartar' })

    drop.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(keep).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(drop).toHaveFocus()
  })

  it('gives focus back to the field it had once editing resumes', () => {
    render(
      <Sheet label="Ficha" onClose={vi.fn()} guard>
        <Draft />
      </Sheet>,
    )
    const field = screen.getByRole('textbox', { name: 'borrador' })

    field.focus()
    escape()
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }))
    expect(field).toHaveFocus()

    escape()
    escape()
    expect(field).toHaveFocus()

    field.blur()
    fireEvent.click(document.querySelector('.modal-sheet-scrim')!)
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }))
    expect(field).toHaveFocus()
  })

  it('never asks when the sheet closes itself', () => {
    const onClose = vi.fn()
    const ref = { current: null as SheetHandle | null }
    render(
      <Sheet label="Ficha" onClose={onClose} guard ref={ref}>
        <p>contenido</p>
      </Sheet>,
    )
    act(() => ref.current!.close())
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('close animation', () => {
  it('plays the exit and calls onClose on transitionend', () => {
    stubExitDuration('0.32s')
    const onClose = vi.fn()
    render(
      <Sheet label="x" onClose={onClose}>
        <p>contenido</p>
      </Sheet>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(panel()).toHaveClass('modal-sheet--closing')
    expect(document.querySelector('.modal-sheet-scrim')).toHaveClass(
      'modal-sheet-scrim--closing',
    )
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.transitionEnd(panel())
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('ignores transitionend bubbling from children', () => {
    stubExitDuration('0.32s')
    const onClose = vi.fn()
    render(
      <Sheet label="x" onClose={onClose}>
        <button>hijo</button>
      </Sheet>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.transitionEnd(screen.getByRole('button', { name: 'hijo' }))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('falls back to a timeout when transitionend never fires', () => {
    vi.useFakeTimers()
    stubExitDuration('0.32s')
    const onClose = vi.fn()
    render(
      <Sheet label="x" onClose={onClose}>
        <p>contenido</p>
      </Sheet>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    vi.advanceTimersByTime(320)
    expect(onClose).not.toHaveBeenCalled()
    vi.advanceTimersByTime(100)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('a late transitionend after the fallback does not close twice', () => {
    vi.useFakeTimers()
    stubExitDuration('0.32s')
    const onClose = vi.fn()
    render(
      <Sheet label="x" onClose={onClose}>
        <p>contenido</p>
      </Sheet>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    vi.advanceTimersByTime(500)
    fireEvent.transitionEnd(panel())
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('rapid double dismiss closes exactly once', () => {
    stubExitDuration('0.32s')
    const onClose = vi.fn()
    render(
      <Sheet label="x" onClose={onClose}>
        <p>contenido</p>
      </Sheet>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(document.querySelector('.modal-sheet-scrim')!)
    fireEvent.transitionEnd(panel())
    fireEvent.transitionEnd(panel())
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('focus management', () => {
  it('moves initial focus to the panel', () => {
    render(
      <Sheet label="x" onClose={vi.fn()}>
        <button>uno</button>
      </Sheet>,
    )
    expect(document.activeElement).toBe(panel())
  })

  it('Tab on the last focusable wraps to the first', () => {
    render(
      <Sheet label="x" onClose={vi.fn()}>
        <button>uno</button>
        <button>dos</button>
      </Sheet>,
    )
    screen.getByRole('button', { name: 'dos' }).focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'uno' }),
    )
  })

  it('Shift+Tab from the first focusable (or the panel) wraps to the last', () => {
    render(
      <Sheet label="x" onClose={vi.fn()}>
        <button>uno</button>
        <button>dos</button>
      </Sheet>,
    )
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'dos' }),
    )
    screen.getByRole('button', { name: 'uno' }).focus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'dos' }),
    )
  })

  it('Tab pulls focus back in after the focused element was unmounted', () => {
    render(
      <Sheet label="x" onClose={vi.fn()}>
        <button>uno</button>
        <button>dos</button>
      </Sheet>,
    )
    ;(document.activeElement as HTMLElement).blur()
    expect(document.activeElement).toBe(document.body)
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'uno' }),
    )
    ;(document.activeElement as HTMLElement).blur()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'dos' }),
    )
  })

  it('restores focus to the previously focused element on unmount', () => {
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    const { unmount } = render(
      <Sheet label="x" onClose={vi.fn()}>
        <button>uno</button>
      </Sheet>,
    )
    expect(document.activeElement).toBe(panel())
    unmount()
    expect(document.activeElement).toBe(outside)
    outside.remove()
  })
})

describe('on-screen keyboard', () => {
  afterEach(() => vi.restoreAllMocks())

  function stubViewport(height: number, offsetTop = 0, scale = 1) {
    const viewport = Object.assign(new EventTarget(), {
      height,
      offsetTop,
      scale,
    })
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(754)
    vi.stubGlobal('visualViewport', viewport)
    vi.stubGlobal('scrollTo', vi.fn())
    return viewport
  }

  function renderSheet() {
    return render(
      <Sheet label="x" onClose={vi.fn()}>
        <input />
      </Sheet>,
    )
  }

  function inset() {
    return panel().style.getPropertyValue('--keyboard-inset')
  }

  it('rests on the keyboard while it covers the page, and comes back down', () => {
    const viewport = stubViewport(754)
    renderSheet()
    expect(inset()).toBe('0px')
    viewport.height = 384
    viewport.dispatchEvent(new Event('resize'))
    expect(inset()).toBe('370px')
    viewport.height = 754
    viewport.dispatchEvent(new Event('resize'))
    expect(inset()).toBe('0px')
  })

  it('counts only what stays covered when the browser pans the page', () => {
    const viewport = stubViewport(384)
    renderSheet()
    viewport.offsetTop = 100
    viewport.dispatchEvent(new Event('scroll'))
    expect(inset()).toBe('270px')
  })

  it('puts the page back when the browser pans it to reveal a field', () => {
    const viewport = stubViewport(754)
    vi.stubGlobal('scrollY', 100)
    renderSheet()
    vi.stubGlobal('scrollY', 134)
    window.dispatchEvent(new Event('scroll'))
    expect(window.scrollTo).not.toHaveBeenCalled()
    vi.stubGlobal('scrollY', 483)
    viewport.height = 384
    viewport.offsetTop = 349
    viewport.dispatchEvent(new Event('resize'))
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith(0, 134)
  })

  it('does not take a sub-pixel offset for a pan', () => {
    const viewport = stubViewport(754, 0.33)
    vi.stubGlobal('scrollY', 100)
    renderSheet()
    vi.stubGlobal('scrollY', 134)
    window.dispatchEvent(new Event('scroll'))
    expect(window.scrollTo).not.toHaveBeenCalled()
    viewport.offsetTop = 349
    viewport.dispatchEvent(new Event('resize'))
    expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith(0, 134)
  })

  it('does not trust innerHeight, which shrinks for a moment on iOS', () => {
    const viewport = stubViewport(754)
    renderSheet()
    vi.stubGlobal('innerHeight', 384)
    viewport.height = 384
    viewport.dispatchEvent(new Event('resize'))
    expect(inset()).toBe('370px')
  })

  it('ignores a rounding error in the zoom level', () => {
    stubViewport(384, 0, 1.0000001)
    renderSheet()
    expect(inset()).toBe('370px')
  })

  it('leaves the page alone while it is pinch-zoomed', () => {
    const viewport = stubViewport(377, 0, 2)
    renderSheet()
    viewport.offsetTop = 80
    viewport.dispatchEvent(new Event('scroll'))
    expect(window.scrollTo).not.toHaveBeenCalled()
  })

  it('opens above a keyboard that is already up', () => {
    stubViewport(384)
    renderSheet()
    expect(inset()).toBe('370px')
  })

  it('stays down when the page is pinch-zoomed', () => {
    stubViewport(377, 0, 2)
    renderSheet()
    expect(inset()).toBe('0px')
  })

  it('stops following the viewport once unmounted', () => {
    const viewport = stubViewport(754)
    const { unmount } = renderSheet()
    const el = panel()
    unmount()
    viewport.height = 384
    viewport.dispatchEvent(new Event('resize'))
    viewport.dispatchEvent(new Event('scroll'))
    expect(el.style.getPropertyValue('--keyboard-inset')).toBe('0px')
  })
})

describe('body scroll lock', () => {
  it('locks body scroll while mounted and restores the previous value', () => {
    document.body.style.overflow = 'scroll'
    const { unmount } = render(
      <Sheet label="x" onClose={vi.fn()}>
        <p>contenido</p>
      </Sheet>,
    )
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('scroll')
  })

  it('keeps the lock while sheets overlap and releases it after the last one', () => {
    const first = render(
      <Sheet label="a" onClose={vi.fn()}>
        <p>una</p>
      </Sheet>,
    )
    const second = render(
      <Sheet label="b" onClose={vi.fn()}>
        <p>otra</p>
      </Sheet>,
    )
    expect(document.body.style.overflow).toBe('hidden')
    first.unmount()
    expect(document.body.style.overflow).toBe('hidden')
    second.unmount()
    expect(document.body.style.overflow).toBe('')
  })

  it('releases the lock whichever sheet unmounts last', () => {
    const first = render(
      <Sheet label="a" onClose={vi.fn()}>
        <p>una</p>
      </Sheet>,
    )
    const second = render(
      <Sheet label="b" onClose={vi.fn()}>
        <p>otra</p>
      </Sheet>,
    )
    second.unmount()
    expect(document.body.style.overflow).toBe('hidden')
    first.unmount()
    expect(document.body.style.overflow).toBe('')
  })
})

describe('Sheet step swap', () => {
  function stubReducedMotion(reduce: boolean) {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: reduce, media: query })),
    )
  }

  function renderStep(step: string) {
    return (
      <Sheet label="Pasos" step={step} onClose={vi.fn()}>
        <p>{step}</p>
      </Sheet>
    )
  }

  it('fades the new step in, and leaves the grip alone', () => {
    stubReducedMotion(false)
    const animate = vi.spyOn(Element.prototype, 'animate')
    const { rerender } = render(renderStep('a'))
    expect(animate).not.toHaveBeenCalled()

    rerender(renderStep('b'))

    expect(animate).toHaveBeenCalledOnce()
    expect(animate.mock.contexts[0]).toBe(screen.getByText('b'))
    expect(animate.mock.calls[0]).toEqual([
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 140, easing: 'ease' },
    ])
  })

  it('does not fade when the step stays the same', () => {
    stubReducedMotion(false)
    const animate = vi.spyOn(Element.prototype, 'animate')
    const { rerender } = render(renderStep('a'))
    rerender(renderStep('a'))
    expect(animate).not.toHaveBeenCalled()
  })

  it('does not fade under reduced motion', () => {
    stubReducedMotion(true)
    const animate = vi.spyOn(Element.prototype, 'animate')
    const { rerender } = render(renderStep('a'))
    rerender(renderStep('b'))
    expect(animate).not.toHaveBeenCalled()
  })
})
