const key = (listId: string) => `push-sharing-intent:${listId}`

export function markSharingIntent(listId: string) {
  localStorage.setItem(key(listId), '1')
}

export function hasSharingIntent(listId: string): boolean {
  return localStorage.getItem(key(listId)) !== null
}
