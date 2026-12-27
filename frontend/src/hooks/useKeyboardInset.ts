import { useLayoutEffect } from 'react'

export function useKeyboardInset(ref: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const el = ref.current
    if (!viewport || !el) return
    let pageTop = window.scrollY
    const update = () => {
      const zoomed = viewport.scale !== 1
      if (viewport.offsetTop === 0) pageTop = window.scrollY
      else if (!zoomed) window.scrollTo(0, pageTop)
      const covered = zoomed
        ? 0
        : window.innerHeight - viewport.offsetTop - viewport.height
      el.style.setProperty(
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
  }, [ref])
}
