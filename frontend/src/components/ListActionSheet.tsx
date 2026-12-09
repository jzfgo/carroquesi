import { ChevronRight, Pencil, Receipt, Star, Store, Users } from 'lucide-react'
import { useRef, useState } from 'react'
import { useFeatureFlags } from '../contexts/FeatureFlagsContext'
import { BOARD_NAMES, type BoardName } from '../lib/boards'
import { CURATED_EMOJIS } from '../lib/curatedEmojis'
import { FLAGS } from '../lib/featureFlags'
import type { ListStoreEntry } from '../types'
import './ListActionSheet.css'
import { ListMembersSheet } from './ListMembersSheet'
import { ReportSwitchRow } from './ReportSwitchRow'
import { Sheet, type SheetHandle } from './Sheet'

type SubState = 'actions' | 'members' | 'stores' | 'confirm-delete'

const LABELS: Record<Exclude<SubState, 'members'>, string> = {
  actions: 'Opciones de lista',
  stores: 'Tiendas',
  'confirm-delete': 'Confirmar eliminación',
}

const MEMBER_CAP = 5

interface Props {
  listId: string
  listName: string
  listEmoji: string | null
  currentUserId: string
  ownerId: string
  isDefault: boolean
  memberCount?: number
  board?: BoardName
  onBoardChange?: (board: BoardName) => void
  onRename: (newName: string) => void
  onEmojiChange: (emoji: string | null) => void
  onDelete: () => void
  onSetDefault: () => void
  onDefaultLocked: () => void
  onReceiptScan?: () => void
  onClose: () => void
  onLeftList?: () => void
  onListSuspect?: () => void
  storeEntries?: ListStoreEntry[]
  onRenameStore?: (storeKey: string, displayName: string) => void
}

export function ListActionSheet({
  listId,
  listName,
  listEmoji,
  currentUserId,
  ownerId,
  isDefault,
  memberCount,
  board,
  onBoardChange,
  onRename,
  onEmojiChange,
  onDelete,
  onSetDefault,
  onDefaultLocked,
  onReceiptScan,
  onClose,
  onLeftList,
  onListSuspect,
  storeEntries,
  onRenameStore,
}: Props) {
  const [subState, setSubState] = useState<SubState>('actions')
  const [nameValue, setNameValue] = useState(listName)
  const [editingStoreKey, setEditingStoreKey] = useState<string | null>(null)
  const [storeNameValue, setStoreNameValue] = useState('')
  const sheetRef = useRef<SheetHandle>(null)
  const isOwner = ownerId === currentUserId
  const { isEnabled } = useFeatureFlags()

  if (subState === 'members') {
    return (
      <ListMembersSheet
        listId={listId}
        currentUserId={currentUserId}
        ownerId={ownerId}
        onClose={() => setSubState('actions')}
        onLeft={onLeftList}
        onListSuspect={onListSuspect}
      />
    )
  }

  const commitName = () => {
    const trimmed = nameValue.trim()
    if (trimmed && trimmed !== listName) onRename(trimmed)
  }
  const trimmedStore = storeNameValue.trim()

  return (
    <Sheet
      ref={sheetRef}
      className="list-action-sheet"
      step={subState}
      label={LABELS[subState]}
      onClose={onClose}
      onDismiss={
        subState === 'actions' ? undefined : () => setSubState('actions')
      }
    >
      {subState === 'actions' && (
        <div className="list-options">
          <div className="list-options__identity">
            <span className="list-options__emoji-tile" aria-hidden>
              {listEmoji ?? ''}
            </span>
            <input
              className="list-options__name"
              type="text"
              value={nameValue}
              onChange={(e) => setNameValue(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
              aria-label="Nombre de la lista"
            />
          </div>

          <div
            className="list-options__emoji-grid"
            role="group"
            aria-label="Emoji de la lista"
          >
            <button
              type="button"
              className={`list-options__emoji list-options__emoji--none${listEmoji === null ? ' list-options__emoji--active' : ''}`}
              onClick={() => onEmojiChange(null)}
              aria-label="Ninguno"
            >
              ∅
            </button>
            {CURATED_EMOJIS.map((emoji) => (
              <button
                type="button"
                key={emoji}
                className={`list-options__emoji${emoji === listEmoji ? ' list-options__emoji--active' : ''}`}
                onClick={() => onEmojiChange(emoji)}
                aria-label={emoji}
              >
                {emoji}
              </button>
            ))}
          </div>

          {board && onBoardChange && (
            <div className="list-options__board">
              <p className="list-options__board-label">Tablero</p>
              <div
                className="list-options__swatches"
                role="group"
                aria-label="Tablero"
              >
                {BOARD_NAMES.map((name) => (
                  <button
                    type="button"
                    key={name}
                    className={`list-options__swatch${name === board ? ' list-options__swatch--active' : ''}`}
                    style={{ background: `var(--board-${name})` }}
                    onClick={() => onBoardChange(name)}
                    aria-label={name}
                    aria-pressed={name === board}
                  />
                ))}
              </div>
              <p className="list-options__board-note">
                El tablero es tuyo — cada miembro ve el suyo. El nombre y el
                emoji son de la lista.
              </p>
            </div>
          )}

          <div className="list-options__row">
            <Star size={18} className="list-options__row-icon" aria-hidden />
            <span className="list-options__row-label">
              Lista predeterminada
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={isDefault}
              aria-disabled={isDefault || undefined}
              className={`list-options__switch${isDefault ? ' list-options__switch--on list-options__switch--locked' : ''}`}
              onClick={isDefault ? onDefaultLocked : onSetDefault}
              aria-label="Lista predeterminada"
            >
              <span className="list-options__switch-knob" aria-hidden />
            </button>
          </div>

          {isOwner && isEnabled(FLAGS.MONTHLY_REPORT) && (
            <ReportSwitchRow listId={listId} onListSuspect={onListSuspect} />
          )}

          <button
            type="button"
            className="list-options__row list-options__row--link"
            onClick={() => setSubState('members')}
          >
            <Users size={18} className="list-options__row-icon" aria-hidden />
            <span className="list-options__row-label">Miembros</span>
            <span className="list-options__row-meta">
              {memberCount != null && (
                <span className="list-options__count">
                  {memberCount} de {MEMBER_CAP}
                </span>
              )}
              <ChevronRight size={14} aria-hidden />
            </span>
          </button>

          {onRenameStore && (storeEntries?.length ?? 0) > 0 && (
            <button
              type="button"
              className="list-options__row list-options__row--link"
              onClick={() => setSubState('stores')}
            >
              <Store size={18} className="list-options__row-icon" aria-hidden />
              <span className="list-options__row-label">Tiendas</span>
              <span className="list-options__row-meta">
                <span className="list-options__count">
                  {storeEntries?.length}
                </span>
                <ChevronRight size={14} aria-hidden />
              </span>
            </button>
          )}

          {onReceiptScan && (
            <button
              type="button"
              className="list-options__row"
              onClick={() => {
                onReceiptScan()
                sheetRef.current?.close()
              }}
            >
              <Receipt
                size={18}
                className="list-options__row-icon"
                aria-hidden
              />
              <span className="list-options__row-label">Escanear ticket</span>
              <span />
            </button>
          )}

          {isOwner && (
            <button
              type="button"
              className="list-options__delete"
              onClick={() => setSubState('confirm-delete')}
            >
              Eliminar lista
            </button>
          )}
        </div>
      )}

      {subState === 'stores' && (
        <div className="list-options">
          <p className="list-options__sub-title">Tiendas</p>
          {(storeEntries ?? []).map((entry) =>
            editingStoreKey === entry.store_key ? (
              <div
                key={entry.store_key}
                className="list-options__store-row list-options__store-row--editing"
              >
                <input
                  className="list-options__store-input"
                  type="text"
                  value={storeNameValue}
                  onChange={(e) => setStoreNameValue(e.target.value)}
                  onBlur={() => {
                    if (trimmedStore)
                      onRenameStore?.(entry.store_key, trimmedStore)
                    setEditingStoreKey(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                  }}
                  autoFocus
                  aria-label={`Nombre de ${entry.display_name}`}
                />
              </div>
            ) : (
              <button
                type="button"
                key={entry.store_key}
                className="list-options__store-row"
                onClick={() => {
                  setEditingStoreKey(entry.store_key)
                  setStoreNameValue(entry.display_name)
                }}
                aria-label={`Renombrar ${entry.display_name}`}
              >
                <span className="list-options__store-name">
                  {entry.display_name}
                </span>
                <Pencil
                  size={16}
                  className="list-options__store-pencil"
                  aria-hidden
                />
              </button>
            ),
          )}
        </div>
      )}

      {subState === 'confirm-delete' && (
        <div className="list-options">
          <p className="list-options__sub-title">{listName}</p>
          <p className="list-action-sheet__warning">
            Se eliminarán todos los productos. Esta acción no se puede deshacer.
          </p>
          <button
            className="list-action-sheet__confirm-btn"
            onClick={onDelete}
            aria-label="Sí, eliminar lista"
          >
            Sí, eliminar lista
          </button>
          <button
            className="list-action-sheet__cancel-btn"
            onClick={() => setSubState('actions')}
            aria-label="Cancelar"
          >
            Cancelar
          </button>
        </div>
      )}
    </Sheet>
  )
}
