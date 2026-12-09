import { useRef, useState } from 'react'

export function useSwipeToDismissRow(onDismiss: () => void) {
  const [phase, setPhase] = useState<'idle' | 'dragging' | 'dismissing'>('idle')
  const [deltaX, setDeltaXState] = useState(0)
  const deltaXRef = useRef(0)
  const setDeltaX = (v: number) => {
    deltaXRef.current = v
    setDeltaXState(v)
  }

  const startX = useRef(0)
  const startY = useRef(0)
  const axis = useRef<null | 'horizontal' | 'vertical'>(null)
  const widthRef = useRef(0)
  const [width, setWidth] = useState(0)
  const activePointer = useRef<number | null>(null)
  const moved = useRef(false)

  const reset = () => {
    axis.current = null
    activePointer.current = null
    setDeltaX(0)
    setPhase('idle')
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (phase === 'dismissing') return
    activePointer.current = e.pointerId
    startX.current = e.clientX
    startY.current = e.clientY
    axis.current = null
    moved.current = false
    const w = e.currentTarget.getBoundingClientRect().width
    widthRef.current = w
    setWidth(w)
    setDeltaX(0)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (activePointer.current !== e.pointerId) return
    const dx = e.clientX - startX.current
    const dy = e.clientY - startY.current

    if (axis.current === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      axis.current = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical'
      if (axis.current === 'horizontal') {
        moved.current = true
        setPhase('dragging')
        e.currentTarget.setPointerCapture(e.pointerId)
      }
    }

    if (axis.current === 'horizontal') setDeltaX(dx)
  }

  const onPointerUp = (e: React.PointerEvent) => {
    if (activePointer.current !== e.pointerId) return
    if (axis.current !== 'horizontal') {
      reset()
      return
    }
    const threshold = Math.min(widthRef.current * 0.4, 96)
    if (Math.abs(deltaXRef.current) >= threshold) {
      activePointer.current = null
      setPhase('dismissing')
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        onDismiss()
      }
    } else {
      reset()
    }
  }

  const onTransitionEnd = () => {
    if (phase === 'dismissing') onDismiss()
  }

  const onClickCapture = (e: React.MouseEvent) => {
    if (moved.current) {
      e.stopPropagation()
      e.preventDefault()
      moved.current = false
    }
  }

  const opacity =
    phase === 'dragging' && width > 0
      ? Math.max(0, 1 - Math.abs(deltaX) / width)
      : undefined

  const style: React.CSSProperties =
    phase === 'dragging'
      ? {
          transform: `translateX(${deltaX}px)`,
          opacity,
          transition: 'none',
          touchAction: 'pan-y',
        }
      : phase === 'dismissing'
        ? {
            transform: `translateX(${deltaX < 0 ? '-' : ''}100%)`,
            opacity: 0,
          }
        : { touchAction: 'pan-y' }

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: reset,
      onTransitionEnd,
      onClickCapture,
    },
    style,
    dismissing: phase === 'dismissing',
  }
}
