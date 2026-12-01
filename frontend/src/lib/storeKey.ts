export function storeKey(text: string): string {
  const folded = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  const key = folded.replace(/[^\p{L}\p{N}]/gu, '')
  return key || folded
}
