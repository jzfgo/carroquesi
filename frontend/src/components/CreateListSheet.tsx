import { useRef, useState } from 'react'
import './CreateListSheet.css'
import { Sheet, type SheetHandle } from './Sheet'

function newCreateKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

interface Props {
  emoji: string
  onCreate: (name: string, emoji: string, createKey: string) => Promise<boolean>
  onClose: () => void
}

export function CreateListSheet({ emoji, onCreate, onClose }: Props) {
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const sheetRef = useRef<SheetHandle>(null)
  const lastCreate = useRef<{ name: string; key: string } | null>(null)

  const handleSubmit = async () => {
    const trimmed = name.trim()
    if (!trimmed || creating) return
    setCreating(true)
    if (lastCreate.current?.name !== trimmed) {
      lastCreate.current = { name: trimmed, key: newCreateKey() }
    }
    const created = await onCreate(
      trimmed,
      emoji,
      lastCreate.current.key,
    ).catch(() => false)
    if (created) sheetRef.current?.close()
    else setCreating(false)
  }

  return (
    <Sheet
      ref={sheetRef}
      className="create-list-sheet"
      label="Nueva lista"
      onClose={onClose}
    >
      <div className="modal-sheet__body">
        <p className="create-list-sheet__title">Nueva lista</p>
        <div className="create-list-sheet__identity">
          <span className="create-list-sheet__emoji-tile" aria-hidden>
            {emoji}
          </span>
          <input
            autoFocus
            className="create-list-sheet__name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSubmit()
            }}
            placeholder="Nombre de la lista"
            aria-label="Nombre de la lista"
          />
        </div>
      </div>
      <button
        type="button"
        className="create-list-sheet__submit modal-sheet__foot"
        disabled={!name.trim() || creating}
        onClick={() => void handleSubmit()}
      >
        Crear lista
      </button>
    </Sheet>
  )
}
