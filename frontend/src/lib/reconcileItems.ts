import type { ListItem } from '../types'

export function reconcileItems(
  serverItems: ListItem[],
  localItems: ListItem[],
  isLocallyNewer: (itemId: string) => boolean,
): ListItem[] {
  const localById = new Map(localItems.map((i) => [i.id, i]))
  const merged: ListItem[] = []

  for (const serverItem of serverItems) {
    if (!isLocallyNewer(serverItem.id)) {
      merged.push(serverItem)
      continue
    }
    const local = localById.get(serverItem.id)
    if (local) merged.push(local)
  }

  const serverIds = new Set(serverItems.map((i) => i.id))
  localItems.forEach((local, index) => {
    if (serverIds.has(local.id) || !isLocallyNewer(local.id)) return
    merged.splice(Math.min(index, merged.length), 0, local)
  })

  return merged
}
