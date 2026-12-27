import { useLayoutEffect } from 'react'

const ZOOM_TOLERANCE = 0.01

type ElementRef = React.RefObject<HTMLElement | null>

export function useKeyboardInset(panelRef: ElementRef, scrimRef: ElementRef) {
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const panel = panelRef.current
    const scrim = scrimRef.current
    if (!viewport || !panel || !scrim) return
    let pageTop = window.scrollY
    const update = () => {
      const zoomed = viewport.scale > 1 + ZOOM_TOLERANCE
      if (viewport.offsetTop === 0) pageTop = window.scrollY
      else if (!zoomed) window.scrollTo(window.scrollX, pageTop)
      const covered = zoomed
        ? 0
        : scrim.offsetHeight - viewport.offsetTop - viewport.height
      panel.style.setProperty(
        '--keyboard-inset',
        `${Math.max(Math.round(covered), 0)}px`,
      )
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    window.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      window.removeEventListener('scroll', update)
    }
  }, [panelRef, scrimRef])
}
