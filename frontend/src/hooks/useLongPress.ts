import { useCallback, useEffect, useRef } from 'react'

export const LONG_PRESS_MS = 500
const LONG_PRESS_MOVE_SLOP_PX = 8

interface Options {
  disabled?: boolean
  delay?: number
}

export function useLongPress(onLongPress: () => void, options: Options = {}) {
  const { disabled = false, delay = LONG_PRESS_MS } = options
  const callbackRef = useRef(onLongPress)
  useEffect(() => {
    callbackRef.current = onLongPress
  }, [onLongPress])

  const timerRef = useRef<number | null>(null)
  const pointerIdRef = useRef<number | null>(null)
  const startRef = useRef({ x: 0, y: 0 })
  const firedRef = useRef(false)
  const touchActiveRef = useRef(false)

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    pointerIdRef.current = null
  }, [])

  useEffect(() => {
    if (disabled) {
      clearTimer()
      firedRef.current = false
      touchActiveRef.current = false
    }
    return clearTimer
  }, [disabled, clearTimer])

  const onPointerDown = (e: React.PointerEvent) => {
    if (disabled || e.button !== 0) return
    clearTimer()
    firedRef.current = false
    touchActiveRef.current = e.pointerType !== 'mouse'
    pointerIdRef.current = e.pointerId
    startRef.current = { x: e.clientX, y: e.clientY }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      pointerIdRef.current = null
      firedRef.current = true
      callbackRef.current()
    }, delay)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointerIdRef.current !== e.pointerId) return
    const dx = Math.abs(e.clientX - startRef.current.x)
    const dy = Math.abs(e.clientY - startRef.current.y)
    if (dx >= LONG_PRESS_MOVE_SLOP_PX || dy >= LONG_PRESS_MOVE_SLOP_PX) {
      clearTimer()
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    if (pointerIdRef.current !== e.pointerId) return
    clearTimer()
    if (!firedRef.current) touchActiveRef.current = false
  }

  const onPointerCancel = () => {
    clearTimer()
    firedRef.current = false
    touchActiveRef.current = false
  }

  const onClickCapture = (e: React.MouseEvent) => {
    if (firedRef.current) {
      e.stopPropagation()
      e.preventDefault()
      firedRef.current = false
      touchActiveRef.current = false
    }
  }

  const onContextMenu = (e: React.MouseEvent) => {
    if (touchActiveRef.current || firedRef.current) {
      e.preventDefault()
    }
  }

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onClickCapture,
      onContextMenu,
    },
    cancel: clearTimer,
  }
}
