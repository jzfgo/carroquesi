import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

const GAP = 4
const SCREEN_MARGIN = 8

export function useFloatingSuggestions(open: boolean, onClose: () => void) {
  const anchorRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  const place = useCallback(() => {
    const anchor = anchorRef.current
    const list = listRef.current
    if (!anchor || !list) return
    const box = anchor.getBoundingClientRect()
    const screenTop = window.visualViewport?.offsetTop ?? 0
    const bottomEdge = box.top - GAP
    list.style.left = `${box.left}px`
    list.style.width = `${box.width}px`
    list.style.bottom = `${window.innerHeight - bottomEdge}px`
    list.style.maxHeight = `${Math.max(bottomEdge - screenTop - SCREEN_MARGIN, 0)}px`
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    const list = listRef.current
    if (list && 'showPopover' in list) list.showPopover()
    window.addEventListener('resize', place)
    window.visualViewport?.addEventListener('resize', place)
    document.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.visualViewport?.removeEventListener('resize', place)
      document.removeEventListener('scroll', place, true)
    }
  }, [open, place])

  useLayoutEffect(place)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      const anchor = anchorRef.current
      const target = e.target
      if (!anchor || !(target instanceof Node) || anchor.contains(target)) {
        return
      }
      onCloseRef.current()
      if (!anchor.closest('[role="dialog"]')?.contains(target)) {
        swallowClickOn(target)
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () =>
      document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open])

  return { anchorRef, listRef }
}

function swallowClickOn(target: Node) {
  const done = new AbortController()
  const options = { capture: true, signal: done.signal }
  document.addEventListener(
    'click',
    (e) => {
      if (e.target === target) e.stopPropagation()
      done.abort()
    },
    options,
  )
  document.addEventListener('pointerdown', () => done.abort(), options)
}
