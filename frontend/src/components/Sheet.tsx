import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react'
import { createPortal } from 'react-dom'
import { useFocusTrap } from '../hooks/useFocusTrap'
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
  ref?: React.Ref<SheetHandle>
  children: React.ReactNode
}

const EXIT_MARGIN_MS = 80
const STEP_FADE_MS = 140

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
  ref,
  children,
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const scrimRef = useRef<HTMLDivElement>(null)
  const closingRef = useRef(false)
  const closedRef = useRef(false)
  const exitTimerRef = useRef<number | null>(null)
  const callbacksRef = useRef({ onClose, onDismiss })
  useEffect(() => {
    callbacksRef.current = { onClose, onDismiss }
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
    const { onDismiss: override } = callbacksRef.current
    if (override) override()
    else beginClose()
  }, [beginClose])

  useImperativeHandle(ref, () => ({ close: beginClose }), [beginClose])

  const shownStep = useRef(step)
  useLayoutEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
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
  }, [step])

  const swipe = useSwipeToDismiss(panelRef, dismiss)
  useFocusTrap(panelRef)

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
        aria-label={label}
        aria-labelledby={labelledBy}
        tabIndex={-1}
        ref={panelRef}
        {...swipe}
      >
        <div className="modal-sheet__grip">
          <div className="modal-sheet__handle" />
        </div>
        {children}
      </div>
    </>,
    document.body,
  )
}
