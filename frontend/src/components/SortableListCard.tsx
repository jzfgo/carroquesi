import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { ApiList } from '../types'
import { ListCard } from './ListCard'

interface Props {
  list: ApiList
  currentUserId: string
  isOwner: boolean
  onClick: () => void
  onMenuOpen: () => void
  onEmojiTap?: () => void
}

export function SortableListCard({
  list,
  currentUserId,
  isOwner,
  onClick,
  onMenuOpen,
  onEmojiTap,
}: Props) {
  const { listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({
      id: list.id,
    })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  return (
    <div ref={setNodeRef}>
      <ListCard
        list={list}
        currentUserId={currentUserId}
        isOwner={isOwner}
        onClick={onClick}
        onMenuOpen={onMenuOpen}
        onEmojiTap={onEmojiTap}
        dragHandleProps={listeners}
        style={style}
        isDragging={isDragging}
      />
    </div>
  )
}
