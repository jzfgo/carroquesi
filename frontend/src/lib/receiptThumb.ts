import { getReceiptThumbUrl } from './api'
import { loadThumb, saveThumb } from './listStore'

export async function loadReceiptThumb(
  getToken: () => Promise<string>,
  listId: string,
  scanId: string,
): Promise<Blob | string> {
  const stored = await loadThumb(listId, scanId)
  if (stored) return stored
  const { url } = await getReceiptThumbUrl(getToken, listId, scanId)
  try {
    const answer = await fetch(url)
    if (!answer.ok) return url
    const thumb = await answer.blob()
    if (thumb.type.startsWith('image/')) void saveThumb(listId, scanId, thumb)
    return thumb
  } catch {
    return url
  }
}
