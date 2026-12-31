import { render } from '@testing-library/react'
import { useRef, type ReactNode } from 'react'
import { ScrollAnchor } from './ScrollAnchor'

function makeRect(top: number, height: number): DOMRect {
  return {
    top,
    bottom: top + height,
    left: 0,
    right: 390,
    width: 390,
    height,
    x: 0,
    y: top,
    toJSON: () => ({}),
  }
}

describe('ScrollAnchor', () => {
  let rects: Map<string, DOMRect>
  let scrollBy: ReturnType<typeof vi.fn>
  let onMutate: (() => void) | null

  beforeEach(() => {
    rects = new Map()
    scrollBy = vi.fn()
    onMutate = null
    vi.stubGlobal('scrollY', 200)
    vi.stubGlobal('innerHeight', 800)
    vi.stubGlobal('scrollBy', scrollBy)
    vi.stubGlobal('visualViewport', undefined)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        return rects.get(this.dataset.anchor ?? '') ?? makeRect(0, 0)
      },
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function Harness({
    resetKey = 'list-1:success:0:',
    outerAriaHidden = false,
    tick = 0,
    children,
  }: {
    resetKey?: string
    outerAriaHidden?: boolean
    tick?: number
    children: ReactNode
  }) {
    const ref = useRef<HTMLDivElement>(null)
    return (
      <div aria-hidden={outerAriaHidden || undefined}>
        <div ref={ref} className="list-screen">
          <div className="list-header" data-anchor="header" />
          <ScrollAnchor containerRef={ref} resetKey={resetKey}>
            <div className="item-list">
              {children}
              {tick > 0 && (
                <div
                  key={tick}
                  ref={(el) => {
                    if (el && onMutate) {
                      const fn = onMutate
                      onMutate = null
                      fn()
                    }
                  }}
                />
              )}
            </div>
          </ScrollAnchor>
        </div>
      </div>
    )
  }

  it('compensates a positive shift above the anchored element', () => {
    rects.set('header', makeRect(0, 56))
    rects.set('row-1', makeRect(120, 50))
    const { rerender } = render(
      <Harness>
        {[<div key="row-1" className="item-card" data-anchor="row-1" />]}
      </Harness>,
    )

    onMutate = () => rects.set('row-1', makeRect(153.9, 50))
    rerender(
      <Harness tick={1}>
        {[
          <div key="added" className="item-card" data-anchor="added" />,
          <div key="row-1" className="item-card" data-anchor="row-1" />,
        ]}
      </Harness>,
    )

    expect(scrollBy).toHaveBeenCalledTimes(1)
    const [x, y] = scrollBy.mock.calls[0] as [number, number]
    expect(x).toBe(0)
    expect(y).toBeCloseTo(33.9, 5)
  })

  it('compensates a negative shift when content above shrinks', () => {
    rects.set('header', makeRect(0, 56))
    rects.set('row-1', makeRect(180, 50))
    const { rerender } = render(
      <Harness>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    onMutate = () => rects.set('row-1', makeRect(121, 50))
    rerender(
      <Harness tick={1}>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(0, -59)
  })

  it.each([0, 0.9, -0.5])('does not scroll when delta is %s px', (delta) => {
    rects.set('header', makeRect(0, 56))
    rects.set('row-1', makeRect(120, 50))
    const { rerender } = render(
      <Harness>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    onMutate = () => rects.set('row-1', makeRect(120 + delta, 50))
    rerender(
      <Harness tick={1}>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('does not scroll when window.scrollY is 0', () => {
    vi.stubGlobal('scrollY', 0)
    rects.set('header', makeRect(0, 56))
    rects.set('row-1', makeRect(120, 50))
    const { rerender } = render(
      <Harness>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    onMutate = () => rects.set('row-1', makeRect(180, 50))
    rerender(
      <Harness tick={1}>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('does not scroll while visualViewport is panned by the keyboard', () => {
    vi.stubGlobal('visualViewport', { offsetTop: 100, scale: 1 })
    rects.set('header', makeRect(0, 56))
    rects.set('row-1', makeRect(120, 50))
    const { rerender } = render(
      <Harness>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    onMutate = () => rects.set('row-1', makeRect(180, 50))
    rerender(
      <Harness tick={1}>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('compensates when visualViewport offsetTop is sub-pixel', () => {
    vi.stubGlobal('visualViewport', { offsetTop: 0.5, scale: 1 })
    rects.set('header', makeRect(0, 56))
    rects.set('row-1', makeRect(120, 50))
    const { rerender } = render(
      <Harness>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    onMutate = () => rects.set('row-1', makeRect(160, 50))
    rerender(
      <Harness tick={1}>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(0, 40)
  })

  it('compensates when pinch-zoomed even if visualViewport.offsetTop >= 1', () => {
    vi.stubGlobal('visualViewport', { offsetTop: 80, scale: 2 })
    rects.set('header', makeRect(0, 56))
    rects.set('row-1', makeRect(120, 50))
    const { rerender } = render(
      <Harness>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    onMutate = () => rects.set('row-1', makeRect(160, 50))
    rerender(
      <Harness tick={1}>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(0, 40)
  })

  it('anchors on the first candidate crossing below the sticky header bottom', () => {
    rects.set('header', makeRect(0, 56))
    rects.set('above', makeRect(0, 56))
    rects.set('partial', makeRect(40, 50))
    rects.set('below', makeRect(90, 50))
    const { rerender } = render(
      <Harness>
        <div className="item-card" data-anchor="above" />
        <div className="item-card" data-anchor="partial" />
        <div className="item-card" data-anchor="below" />
      </Harness>,
    )

    onMutate = () => {
      rects.set('above', makeRect(0, 56))
      rects.set('partial', makeRect(74, 50))
      rects.set('below', makeRect(200, 50))
    }
    rerender(
      <Harness tick={1}>
        <div className="item-card" data-anchor="above" />
        <div className="item-card" data-anchor="partial" />
        <div className="item-card" data-anchor="below" />
      </Harness>,
    )

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(0, 34)
  })

  it('skips zero-height, aria-hidden and inert candidates inside the list', () => {
    rects.set('header', makeRect(0, 56))
    rects.set('zero', makeRect(100, 0))
    rects.set('hidden', makeRect(100, 50))
    rects.set('inert', makeRect(150, 50))
    rects.set('visible', makeRect(200, 50))
    const { rerender } = render(
      <Harness>
        <div className="item-card" data-anchor="zero" />
        <div aria-hidden="true">
          <div className="item-card" data-anchor="hidden" />
        </div>
        <div inert>
          <div className="item-card" data-anchor="inert" />
        </div>
        <div className="item-card" data-anchor="visible" />
      </Harness>,
    )

    onMutate = () => rects.set('visible', makeRect(245, 50))
    rerender(
      <Harness tick={1}>
        <div className="item-card" data-anchor="zero" />
        <div aria-hidden="true">
          <div className="item-card" data-anchor="hidden" />
        </div>
        <div inert>
          <div className="item-card" data-anchor="inert" />
        </div>
        <div className="item-card" data-anchor="visible" />
      </Harness>,
    )

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(0, 45)
  })

  it('still anchors when an ancestor outside the list has aria-hidden', () => {
    rects.set('header', makeRect(0, 56))
    rects.set('row-1', makeRect(120, 50))
    const { rerender } = render(
      <Harness outerAriaHidden>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    onMutate = () => rects.set('row-1', makeRect(150, 50))
    rerender(
      <Harness outerAriaHidden tick={1}>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    expect(scrollBy).toHaveBeenCalledExactlyOnceWith(0, 30)
  })

  it('does not scroll when the anchored element unmounts during the update', () => {
    rects.set('header', makeRect(0, 56))
    rects.set('row-1', makeRect(120, 50))
    const { rerender } = render(
      <Harness>
        <div key="old" className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    onMutate = () => rects.set('row-2', makeRect(180, 50))
    rerender(
      <Harness tick={1}>
        <div key="new" className="item-card" data-anchor="row-2" />
      </Harness>,
    )

    expect(scrollBy).not.toHaveBeenCalled()
  })

  it('does not scroll when resetKey changes', () => {
    rects.set('header', makeRect(0, 56))
    rects.set('row-1', makeRect(120, 50))
    const { rerender } = render(
      <Harness resetKey="list-1:success:0:">
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    onMutate = () => rects.set('row-1', makeRect(200, 50))
    rerender(
      <Harness resetKey="list-1:success:1:" tick={1}>
        <div className="item-card" data-anchor="row-1" />
      </Harness>,
    )

    expect(scrollBy).not.toHaveBeenCalled()
  })
})
