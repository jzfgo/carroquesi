import { useCallback, useEffect, useRef, useState } from 'react'

interface Options {
  disabled?: boolean
  resetOnDismiss?: boolean
}

export function useSwipeToDismissRow(
  onDismiss: () => void,
  options: Options = {},
) {
  const { disabled = false, resetOnDismiss = false } = options
  const [phase, setPhase] = useState<'idle' | 'dragging' | 'dismissing'>('idle')
  const [deltaX, setDeltaXState] = useState(0)
  const [prevDisabled, setPrevDisabled] = useState(disabled)
  if (disabled !== prevDisabled) {
    setPrevDisabled(disabled)
    if (disabled) {
      setDeltaXState(0)
      setPhase('idle')
    }
  }
  const deltaXRef = useRef(0)
  const setDeltaX = useCallback((v: number) => {
    deltaXRef.current = v
    setDeltaXState(v)
  }, [])

  const startX = useRef(0)
  const startY = useRef(0)
  const axis = useRef<null | 'horizontal' | 'vertical'>(null)
  const widthRef = useRef(0)
  const [width, setWidth] = useState(0)
  const activePointer = useRef<number | null>(null)
  const moved = useRef(false)

  const reset = useCallback(() => {
    axis.current = null
    activePointer.current = null
    setDeltaX(0)
    setPhase('idle')
  }, [setDeltaX])

  useEffect(() => {
    if (!disabled) return
    axis.current = null
    activePointer.current = null
    deltaXRef.current = 0
    moved.current = false
  }, [disabled])

  const commitDismiss = () => {
    onDismiss()
    if (resetOnDismiss) {
      moved.current = false
      reset()
    }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (disabled || phase === 'dismissing' || e.button !== 0) return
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
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        if (!resetOnDismiss) setPhase('dismissing')
        commitDismiss()
      } else {
        setPhase('dismissing')
      }
    } else {
      reset()
    }
  }

  const onTransitionEnd = (e: React.TransitionEvent) => {
    if (phase === 'dismissing' && e.target === e.currentTarget) {
      commitDismiss()
    }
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

  const style: React.CSSProperties = disabled
    ? {}
    : phase === 'dragging'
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
    dismissing: !disabled && phase === 'dismissing',
    cancel: reset,
  }
}
