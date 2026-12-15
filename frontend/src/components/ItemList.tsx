import { ArrowDown, Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { foldText } from '../lib/foldText'
import { formatAmount } from '../lib/formatPrice'
import { isTripOpen } from '../lib/isTripOpen'
import type { CostSummary } from '../lib/itemCost'
import { compareServerInstants, parseServerInstant } from '../lib/serverInstant'
import { storeKey } from '../lib/storeKey'
import type { DueSuggestion, ElsewhereMatch, ListItem } from '../types'
import { ItemCard } from './ItemCard'
import './ItemList.css'
import './paper.css'
import { SuggestionRow } from './SuggestionRow'

type Status = 'loading' | 'error' | 'success'

interface Props {
  status: Status
  items: ListItem[]
  onTogglePurchased: (itemId: string) => void
  onOpenActions: (itemId: string) => void
  onOpenMenu?: (itemId: string) => void
  onDeleteItem?: (itemId: string) => void
  pendingDeleteIds?: ReadonlySet<string>
  collapsingDeleteIds?: ReadonlySet<string>
  onUndoDelete?: (itemId: string) => void
  focusUndoId?: string | null
  onUndoFocused?: () => void
  onRetry: () => void
  onClone?: (itemId: string) => void
  pendingCost?: CostSummary | null
  totalItems?: number
  footer?: ReactNode
  stack?: ReactNode
  displayStore?: (raw: string) => string
  onCloseTrip?: () => void
  searching?: boolean
  query?: string
  elsewhereMatch?: ElsewhereMatch | null
  onAddFromSearch?: () => void
  stackHits?: number | null
  suggestions?: DueSuggestion[]
  onSuggestionAdd?: (s: DueSuggestion) => void
  onSuggestionDismiss?: (s: DueSuggestion) => void
}

function CostBadge({
  cost,
  className,
}: {
  cost: CostSummary
  className: string
}) {
  return (
    <span className={className}>
      {cost.partial ? '≥ ' : ''}
      {formatAmount(cost.total)}
    </span>
  )
}

export function ItemList({
  status,
  items,
  onTogglePurchased,
  onOpenActions,
  onOpenMenu,
  onDeleteItem,
  pendingDeleteIds,
  collapsingDeleteIds,
  onUndoDelete,
  focusUndoId,
  onUndoFocused,
  onRetry,
  onClone,
  pendingCost,
  totalItems,
  footer,
  stack,
  displayStore = (raw) => raw,
  onCloseTrip,
  searching = false,
  query = '',
  elsewhereMatch = null,
  onAddFromSearch,
  stackHits = null,
  suggestions = [],
  onSuggestionAdd,
  onSuggestionDismiss,
}: Props) {
  if (status === 'loading') {
    return (
      <div className="item-list">
        <div className="paper paper--pending">
          {[0, 1, 2].map((i) => (
            <div key={i} className="item-list__skeleton" aria-hidden />
          ))}
        </div>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="item-list">
        <div className="paper paper--pending item-list__sheet-message">
          <p>No se pudieron cargar los productos</p>
          <button className="item-list__retry" onClick={onRetry}>
            Reintentar
          </button>
        </div>
      </div>
    )
  }

  const active = items
    .filter((i) => !i.purchased)
    .sort((a, b) => compareServerInstants(a.created_at, b.created_at))

  const cart = items
    .filter((i) => i.purchased && isTripOpen(i.purchase_ends_at))
    .sort((a, b) => {
      if (!a.purchased_at && !b.purchased_at) return 0
      if (!a.purchased_at) return 1
      if (!b.purchased_at) return -1
      return compareServerInstants(a.purchased_at, b.purchased_at)
    })

  const pendingEmpty = active.length === 0 && cart.length === 0

  const onList = new Set(
    [...active, ...cart].map((i) => foldText(i.name.trim())),
  )
  const shownSuggestions = suggestions
    .filter((s) => !onList.has(foldText(s.name.trim())))
    .slice(0, 3)

  if (searching && query.trim() !== '' && pendingEmpty) {
    const term = query.trim()
    const boughtOn = elsewhereMatch?.last_purchased_at
      ? parseServerInstant(elsewhereMatch.last_purchased_at).toLocaleDateString(
          'es',
          { day: 'numeric', month: 'short' },
        )
      : null
    return (
      <div className="item-list">
        {stackHits === 0 && (
          <div className="item-list__search-empty">
            <p className="item-list__search-none">
              Nada con <b>{term}</b> en esta lista.
            </p>
            <button
              type="button"
              className="item-list__search-add"
              onClick={onAddFromSearch}
            >
              <Plus size={15} strokeWidth={2.2} aria-hidden /> Añadir «{term}»
            </button>
            {elsewhereMatch && (
              <p className="item-list__search-elsewhere">
                Sí está en <b>{elsewhereMatch.list_name}</b>
                {boughtOn ? `, comprado el ${boughtOn}` : ''}.
              </p>
            )}
          </div>
        )}
        {stack}
      </div>
    )
  }

  if (pendingEmpty) {
    return (
      <div className="item-list">
        <section className="paper paper--pending" aria-label="Por comprar">
          <p className="paper__title">
            <span className="paper__title-text">Por comprar</span>
            <span className="paper__title-meta">
              <span className="paper__title-count">0</span>
            </span>
          </p>
          <div className="item-list__blank">
            <p className="item-list__blank-lead">la hoja está en blanco</p>
            <p className="item-list__blank-hint">
              Escribe abajo lo primero: «2 kg tomates pera».
            </p>
            <ArrowDown
              className="item-list__blank-arrow"
              size={16}
              strokeWidth={1.8}
              aria-hidden
            />
          </div>
        </section>
        {stack}
      </div>
    )
  }

  const activeByStore: {
    key: string
    label: string | null
    items: ListItem[]
  }[] = []
  const groupIndex = new Map<string, (typeof activeByStore)[number]>()
  let storelessGroup: (typeof activeByStore)[number] | null = null
  for (const item of active) {
    const raw = item.stores[0]
    const key = raw ? storeKey(raw) : ''
    let group = groupIndex.get(key)
    if (!group) {
      group = { key, label: raw ? displayStore(raw) : null, items: [] }
      groupIndex.set(key, group)
      if (key === '') {
        storelessGroup = group
      } else {
        activeByStore.push(group)
      }
    }
    group.items.push(item)
  }
  if (storelessGroup) {
    if (activeByStore.length > 0) storelessGroup.label = 'Sin tienda'
    activeByStore.push(storelessGroup)
  }

  return (
    <div className="item-list">
      <section className="paper paper--pending" aria-label="Por comprar">
        <p
          className={`paper__title${
            active.length === 0 ? ' paper__title--cut' : ''
          }`}
        >
          <span className="paper__title-text">Por comprar</span>
          <span className="paper__title-meta">
            {pendingCost && (
              <CostBadge cost={pendingCost} className="item-list__label-cost" />
            )}
            <span className="paper__title-count">
              {totalItems !== undefined && totalItems !== active.length
                ? `${active.length} de ${totalItems}`
                : `${active.length}`}
            </span>
          </span>
        </p>
        {active.length > 0 && (
          <>
            {activeByStore.map((group) => (
              <div key={group.key}>
                {group.label !== null && (
                  <p className="item-list__store-label">{group.label}</p>
                )}
                {group.items.map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
                    onTogglePurchased={onTogglePurchased}
                    onOpenActions={onOpenActions}
                    onOpenMenu={onOpenMenu}
                    onDelete={onDeleteItem}
                    pendingDelete={pendingDeleteIds?.has(item.id) ?? false}
                    collapsingDelete={
                      collapsingDeleteIds?.has(item.id) ?? false
                    }
                    onUndoDelete={onUndoDelete}
                    autoFocusUndo={focusUndoId === item.id}
                    onUndoFocused={onUndoFocused}
                    onClone={onClone}
                  />
                ))}
              </div>
            ))}

            {shownSuggestions.length > 0 && (
              <div className="item-list__suggestions">
                <p className="item-list__suggestions-label">Sueles comprar</p>
                {shownSuggestions.map((s) => (
                  <SuggestionRow
                    key={s.name}
                    suggestion={s}
                    onAdd={(x) => onSuggestionAdd?.(x)}
                    onDismiss={(x) => onSuggestionDismiss?.(x)}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {cart.length > 0 && (
          <div className="talon" role="group" aria-label="En el carro">
            <div className="perf" aria-hidden />
            <div className="talon__head">
              <span className="talon__rubric">En el carro · {cart.length}</span>
              <button
                type="button"
                className="talon__seal"
                onClick={() => onCloseTrip?.()}
              >
                <span className="stamp">Cerrar compra</span>
              </button>
            </div>
            {cart.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                onTogglePurchased={onTogglePurchased}
                onOpenActions={onOpenActions}
                onOpenMenu={onOpenMenu}
                onDelete={onDeleteItem}
                pendingDelete={pendingDeleteIds?.has(item.id) ?? false}
                collapsingDelete={collapsingDeleteIds?.has(item.id) ?? false}
                onUndoDelete={onUndoDelete}
                autoFocusUndo={focusUndoId === item.id}
                onUndoFocused={onUndoFocused}
                onClone={onClone}
              />
            ))}
          </div>
        )}
      </section>
      {footer}

      {stack}
    </div>
  )
}
