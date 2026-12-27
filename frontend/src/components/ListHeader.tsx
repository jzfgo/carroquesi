import { ArrowLeft, Menu, Search } from 'lucide-react'
import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import './ListHeader.css'

const ICON_SIZE = 20

interface Props {
  title: string
  emoji: string | null
  onMenuOpen: () => void
  onBack?: () => void
  onSearch?: () => void
  searchSlot?: ReactNode
  titleRef?: Ref<HTMLHeadingElement>
}

export function ListHeader({
  title,
  emoji,
  onMenuOpen,
  onBack,
  onSearch,
  searchSlot,
  titleRef,
}: Props) {
  const searchButtonRef = useRef<HTMLButtonElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const wasSearchingRef = useRef(Boolean(searchSlot))

  useEffect(() => {
    const isSearching = Boolean(searchSlot)
    if (wasSearchingRef.current && !isSearching) {
      const target = searchButtonRef.current ?? menuButtonRef.current
      target?.focus()
    }
    wasSearchingRef.current = isSearching
  }, [searchSlot])

  return (
    <header className="list-header">
      {searchSlot ?? (
        <>
          {onBack ? (
            <button
              className="list-header__back"
              onClick={onBack}
              aria-label="Volver a las listas"
            >
              <ArrowLeft size={ICON_SIZE} aria-hidden />
            </button>
          ) : (
            <div className="list-header__back" aria-hidden />
          )}
          <h1 className="list-header__title" ref={titleRef} tabIndex={-1}>
            {emoji && (
              <span className="list-header__emoji" aria-hidden>
                {emoji}
              </span>
            )}
            {title}
          </h1>
          <div className="list-header__actions">
            {onSearch && (
              <button
                ref={searchButtonRef}
                className="list-header__action"
                onClick={onSearch}
                aria-label="Buscar en la lista"
              >
                <Search size={ICON_SIZE} />
              </button>
            )}
            <button
              ref={menuButtonRef}
              className="list-header__menu"
              onClick={onMenuOpen}
              aria-label="Abrir menú"
            >
              <Menu size={ICON_SIZE} />
            </button>
          </div>
        </>
      )}
    </header>
  )
}
