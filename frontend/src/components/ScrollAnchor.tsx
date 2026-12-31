import { Component, type ReactNode, type RefObject } from 'react'

const ANCHOR_SELECTOR =
  '.item-card, .trip-card__header, .stack__door, .item-list__store-label, .suggestion-row, .talon__head, .paper__title'
const EXCLUDED_ANCESTOR = '[aria-hidden="true"], [inert]'
const MIN_SHIFT_PX = 1
const ZOOM_TOLERANCE = 0.01

interface Snapshot {
  element: HTMLElement
  top: number
}

interface Props {
  containerRef: RefObject<HTMLElement | null>
  resetKey?: string
  children: ReactNode
}

function isViewportPanned(): boolean {
  const viewport = window.visualViewport
  return (
    viewport != null &&
    viewport.scale <= 1 + ZOOM_TOLERANCE &&
    viewport.offsetTop >= 1
  )
}

function findAnchor(container: HTMLElement): Snapshot | null {
  const header = container.querySelector<HTMLElement>('.list-header')
  const topEdge = header
    ? Math.max(0, header.getBoundingClientRect().bottom)
    : 0
  const bottomEdge = window.innerHeight
  const scope = container.querySelector<HTMLElement>('.item-list') ?? container
  for (const el of scope.querySelectorAll<HTMLElement>(ANCHOR_SELECTOR)) {
    const hidden = el.closest(EXCLUDED_ANCESTOR)
    if (hidden && scope.contains(hidden)) continue
    const rect = el.getBoundingClientRect()
    if (rect.height <= 0) continue
    if (rect.bottom <= topEdge) continue
    if (rect.top >= bottomEdge) return null
    return { element: el, top: rect.top }
  }
  return null
}

export class ScrollAnchor extends Component<Props> {
  getSnapshotBeforeUpdate(prevProps: Props): Snapshot | null {
    if (prevProps.resetKey !== this.props.resetKey) return null
    if (window.scrollY <= 0) return null
    if (isViewportPanned()) return null
    const container = this.props.containerRef.current
    if (!container) return null
    return findAnchor(container)
  }

  componentDidUpdate(
    _prevProps: Props,
    _prevState: unknown,
    snapshot: Snapshot | null,
  ) {
    if (!snapshot || !snapshot.element.isConnected) return
    const delta = snapshot.element.getBoundingClientRect().top - snapshot.top
    if (Math.abs(delta) < MIN_SHIFT_PX) return
    window.scrollBy(0, delta)
  }

  render() {
    return this.props.children
  }
}
