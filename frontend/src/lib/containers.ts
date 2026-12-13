import { foldText } from './foldText'

const CONTAINERS = [
  'bandeja',
  'bote',
  'botella',
  'botellín',
  'brik',
  'frasco',
  'garrafa',
  'lata',
  'malla',
  'tarro',
] as const

const MAX_SUGGESTIONS = 5

interface Line {
  updated_at?: string | null
  pack?: { container?: string | null } | null
}

export function recentContainers(lines: Line[]): string[] {
  return [...lines]
    .sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
    .flatMap((line) => (line.pack?.container ? [line.pack.container] : []))
}

export function containerSuggestions(
  typed: string,
  recent: string[],
): string[] {
  const prefix = foldText(typed.trim())
  const seen = new Set<string>()
  const suggestions: string[] = []
  for (const container of [...recent, ...CONTAINERS]) {
    const key = foldText(container)
    if (seen.has(key) || !key.startsWith(prefix)) continue
    seen.add(key)
    suggestions.push(container)
    if (suggestions.length === MAX_SUGGESTIONS) break
  }
  return suggestions
}
