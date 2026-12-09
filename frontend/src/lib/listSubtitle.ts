interface SubtitleMember {
  user_id: string
  display_name: string
}

interface SubtitleSource {
  members?: SubtitleMember[] | null
  cart_count?: number | null
}

export function listSubtitle(
  list: SubtitleSource,
  currentUserId: string,
): string {
  const others = (list.members ?? [])
    .filter((m) => m.user_id !== currentUserId)
    .map((m) => m.display_name)

  const parts: string[] = []
  if (others.length > 0) parts.push(`${others.join(', ')} y tú`)

  const cart = list.cart_count ?? 0
  if (cart > 0) parts.push(`${cart} en el carro`)

  return parts.join(' · ')
}
