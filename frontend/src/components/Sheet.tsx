import {
  Activity,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { useKeyboardInset } from '../hooks/useKeyboardInset'
import { useSwipeToDismiss } from '../hooks/useSwipeToDismiss'
import './Sheet.css'

export interface SheetHandle {
  close: () => void
}

interface Props {
  onClose: () => void
  onDismiss?: () => void
  label?: string
  labelledBy?: string
  className?: string
  step?: string
  guard?: boolean
  stepGuard?: boolean
  ref?: React.Ref<SheetHandle>
  children: React.ReactNode
}

const EXIT_MARGIN_MS = 80
const STEP_FADE_MS = 140
const DISCARD_STEP = 'discard'
const DISCARD_TITLE = '¿Descartar los cambios?'

let scrollLocks = 0
let overflowBeforeLock = ''

function acquireScrollLock() {
  if (scrollLocks === 0) {
    overflowBeforeLock = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  scrollLocks += 1
}

function releaseScrollLock() {
  scrollLocks -= 1
  if (scrollLocks === 0) {
    document.body.style.overflow = overflowBeforeLock
  }
}

function exitDurationMs(el: HTMLElement): number {
  return getComputedStyle(el)
    .transitionDuration.split(',')
    .reduce((max, part) => {
      const value = parseFloat(part)
      if (Number.isNaN(value)) return max
      return Math.max(max, part.trim().endsWith('ms') ? value : value * 1000)
    }, 0)
}

export function Sheet({
  onClose,
  onDismiss,
  label,
  labelledBy,
  className,
  step,
  guard = false,
  stepGuard = false,
  ref,
  children,
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const scrimRef = useRef<HTMLDivElement>(null)
  const closingRef = useRef(false)
  const closedRef = useRef(false)
  const exitTimerRef = useRef<number | null>(null)
  const [confirming, setConfirming] = useState(false)
  const lastFocusRef = useRef<HTMLElement | null>(null)
  const resumeFocusRef = useRef<HTMLElement | null>(null)
  const callbacksRef = useRef({
    onClose,
    onDismiss,
    guard,
    stepGuard,
    confirming,
  })
  useEffect(() => {
    callbacksRef.current = {
      onClose,
      onDismiss,
      guard,
      stepGuard,
      confirming,
    }
  })

  const finishClose = useCallback(() => {
    if (closedRef.current) return
    closedRef.current = true
    callbacksRef.current.onClose()
  }, [])

  const beginClose = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    const el = panelRef.current
    if (!el) {
      finishClose()
      return
    }
    el.style.transform = ''
    el.style.transition = ''
    el.classList.add('modal-sheet--closing')
    scrimRef.current?.classList.add('modal-sheet-scrim--closing')
    const duration = exitDurationMs(el)
    if (duration <= 0) {
      finishClose()
      return
    }
    el.addEventListener('transitionend', (e) => {
      if (e.target === el) finishClose()
    })
    exitTimerRef.current = window.setTimeout(
      finishClose,
      duration + EXIT_MARGIN_MS,
    )
  }, [finishClose])

  const dismiss = useCallback(() => {
    if (closingRef.current) return
    const {
      onDismiss: override,
      guard,
      stepGuard,
      confirming,
    } = callbacksRef.current
    const asks = override ? stepGuard : guard
    if (!confirming && !override && !asks) {
      beginClose()
      return
    }
    const el = panelRef.current
    if (el?.style.transform) {
      el.style.transition = 'transform var(--dur-slow) var(--ease-spring)'
      el.style.transform = ''
    }
    if (confirming) setConfirming(false)
    else if (asks) {
      const target = lastFocusRef.current
      resumeFocusRef.current = target && el?.contains(target) ? target : null
      setConfirming(true)
    } else override?.()
  }, [beginClose])

  const discard = useCallback(() => {
    const { onDismiss: override } = callbacksRef.current
    if (!override) {
      beginClose()
      return
    }
    resumeFocusRef.current = null
    lastFocusRef.current = null
    setConfirming(false)
    override()
  }, [beginClose])

  useLayoutEffect(() => {
    if (confirming) return
    resumeFocusRef.current?.focus()
    resumeFocusRef.current = null
  }, [confirming])

  useImperativeHandle(ref, () => ({ close: beginClose }), [beginClose])

  const fadeStep = confirming ? DISCARD_STEP : step
  const shownStep = useRef(fadeStep)
  useLayoutEffect(() => {
    if (shownStep.current === fadeStep) return
    shownStep.current = fadeStep
    const panel = panelRef.current
    if (!panel) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const el of panel.children) {
      if (el.classList.contains('modal-sheet__grip')) continue
      el.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: STEP_FADE_MS,
        easing: 'ease',
      })
    }
  }, [fadeStep])

  const swipe = useSwipeToDismiss(panelRef, dismiss)
  useFocusTrap(panelRef)
  useKeyboardInset(panelRef, scrimRef)

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') dismiss()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [dismiss])

  useEffect(() => {
    acquireScrollLock()
    return releaseScrollLock
  }, [])

  useEffect(
    () => () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current)
      }
    },
    [],
  )

  return createPortal(
    <>
      <div className="modal-sheet-scrim" onClick={dismiss} ref={scrimRef} />
      <div
        className={`modal-sheet${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={confirming ? DISCARD_TITLE : label}
        aria-labelledby={confirming ? undefined : labelledBy}
        tabIndex={-1}
        ref={panelRef}
        onFocus={(e) => {
          if (!confirming && e.target instanceof HTMLElement) {
            lastFocusRef.current = e.target
          }
        }}
        {...swipe}
      >
        <div className="modal-sheet__grip">
          <div className="modal-sheet__handle" />
        </div>
        <Activity mode={confirming ? 'hidden' : 'visible'}>{children}</Activity>
        {confirming && (
          <div className="modal-sheet__discard">
            <h2 className="modal-sheet__discard-title">{DISCARD_TITLE}</h2>
            <p className="modal-sheet__discard-body">
              Lo que no has guardado se pierde.
            </p>
            <button
              type="button"
              className="modal-sheet__discard-btn modal-sheet__discard-btn--keep"
              autoFocus
              onClick={() => setConfirming(false)}
            >
              Seguir editando
            </button>
            <button
              type="button"
              className="modal-sheet__discard-btn modal-sheet__discard-btn--drop"
              onClick={discard}
            >
              Descartar
            </button>
          </div>
        )}
      </div>
    </>,
    document.body,
  )
}
