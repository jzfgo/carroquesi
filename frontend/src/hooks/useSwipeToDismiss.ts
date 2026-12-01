import { useRef } from 'react'

function ancestorChain(
  target: EventTarget | null,
  boundary: HTMLElement,
): HTMLElement[] {
  const chain: HTMLElement[] = []
  let el = target instanceof HTMLElement ? target : null
  while (el) {
    chain.push(el)
    if (el === boundary) break
    el = el.parentElement
  }
  return chain
}

export function useSwipeToDismiss(
  sheetRef: React.RefObject<HTMLElement | null>,
  onClose: () => void,
  threshold = 80,
) {
  const startY = useRef<number | null>(null)
  const dragging = useRef(false)
  const scrollers = useRef<HTMLElement[]>([])

  const handleTouchStart = (e: React.TouchEvent) => {
    startY.current = e.touches[0].clientY
    dragging.current = false
    scrollers.current = sheetRef.current
      ? ancestorChain(e.target, sheetRef.current)
      : []
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startY.current === null || !sheetRef.current) return
    const dy = e.touches[0].clientY - startY.current
    if (!dragging.current) {
      if (dy <= 0) return
      if (scrollers.current.some((el) => el.scrollTop > 0)) {
        startY.current = e.touches[0].clientY
        return
      }
      dragging.current = true
      sheetRef.current.style.transition = 'none'
    }
    sheetRef.current.style.transform = `translateY(${Math.max(dy, 0)}px)`
  }

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (startY.current === null || !sheetRef.current) return
    const dy = e.changedTouches[0].clientY - startY.current
    const wasDragging = dragging.current
    startY.current = null
    dragging.current = false
    if (!wasDragging) return
    if (dy > threshold) {
      sheetRef.current.style.transition = ''
      onClose()
    } else {
      sheetRef.current.style.transition =
        'transform var(--dur-slow) var(--ease-spring)'
      sheetRef.current.style.transform = ''
    }
  }

  return {
    onTouchStart: handleTouchStart,
    onTouchMove: handleTouchMove,
    onTouchEnd: handleTouchEnd,
  }
}
