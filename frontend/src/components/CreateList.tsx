import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CURATED_EMOJIS } from '../lib/curatedEmojis'
import './CreateList.css'
import { CreateListSheet } from './CreateListSheet'
import { Mascot } from './Mascot'

interface Props {
  isFirst?: boolean
  onCreate: (name: string, emoji: string, createKey: string) => Promise<boolean>
}

export function CreateList({ isFirst, onCreate }: Props) {
  const [emoji, setEmoji] = useState<string | null>(null)

  const compact = useCompactOnScroll(!isFirst)

  const open = () =>
    setEmoji(CURATED_EMOJIS[Math.floor(Math.random() * CURATED_EMOJIS.length)])

  return (
    <>
      {isFirst ? (
        <div className="create-list-empty">
          <Mascot size={104} />
          <h2 className="create-list-empty__title">Aún no tienes listas</h2>
          <p className="create-list-empty__lead">
            Empieza una y compártela en casa.
          </p>
          <button className="create-list-empty__cta" onClick={open}>
            Crear la primera lista
          </button>
        </div>
      ) : (
        <button
          className={`create-list-fab${compact ? ' create-list-fab--compact' : ''}`}
          onClick={open}
        >
          <Plus size={20} strokeWidth={2.2} aria-hidden />
          <span className="create-list-fab__label">Nueva lista</span>
        </button>
      )}
      {emoji !== null && (
        <CreateListSheet
          emoji={emoji}
          onCreate={onCreate}
          onClose={() => setEmoji(null)}
        />
      )}
    </>
  )
}

const SCROLL_SLACK = 8

function useCompactOnScroll(enabled: boolean) {
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      if (y <= 0) setCompact(false)
      else if (y - last > SCROLL_SLACK) setCompact(true)
      else if (last - y > SCROLL_SLACK) setCompact(false)
      else return
      last = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [enabled])

  return compact
}
