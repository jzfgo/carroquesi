import type { ParsedInput } from '../types'
import { readPackText } from './packText'

export const FIELD_SIGILS = {
  quantity: '+',
  brand: '#',
  stores: '@',
  ean: '|',
  pack: '*',
} as const

const SINGLE_SIGIL_MAP: Record<
  string,
  keyof Omit<ParsedInput, 'name' | 'stores' | 'pack'>
> = {
  [FIELD_SIGILS.quantity]: 'quantity',
  [FIELD_SIGILS.brand]: 'brand',
}

const QUOTED_RE = /(?:"([^"]*)"|'([^']*)')/g
const PH = String.fromCharCode(0)
const RESTORE_RE = new RegExp(PH + 'q(\\d+)' + PH, 'g')
const SIGILS: ReadonlySet<string> = new Set(Object.values(FIELD_SIGILS))
const PACK_START_RE = new RegExp(`^(?:\\d|[x×]\\d|pack\\d|${PH})`, 'i')

function opensPack(value: string, next: string | undefined): boolean {
  if (PACK_START_RE.test(value)) return true
  if (next === undefined) return false
  if (/^[x×]$/i.test(value)) return /^\d/.test(next)
  return /^pack$/i.test(value) && /^(?:\d|de$)/i.test(next)
}
const MAX_PACK_WORDS = 5

function readEan(groups: string[]): { ean: string; taken: number } | null {
  let digits = ''
  let short: { ean: string; taken: number } | null = null
  for (let k = 0; k < groups.length && /^\d*$/.test(groups[k]); k++) {
    digits += groups[k]
    if (digits.length === 13) return { ean: digits, taken: k }
    if (digits.length === 8) short = { ean: digits, taken: k }
  }
  return short
}

export function parseInput(raw: string): ParsedInput {
  const placeholders: string[] = []
  const withPlaceholders = raw.replace(
    QUOTED_RE,
    (_match, dq: string | undefined, sq: string | undefined) => {
      const key = `${PH}q${placeholders.length}${PH}`
      placeholders.push(dq ?? sq ?? '')
      return key
    },
  )
  const restore = (s: string) =>
    s.replace(RESTORE_RE, (_, i: string) => placeholders[+i])

  const words = withPlaceholders.trim().split(/\s+/).filter(Boolean)

  const result: ParsedInput = {
    name: '',
    quantity: null,
    brand: null,
    stores: [],
  }
  const nameWords: string[] = []

  let currentField:
    keyof Omit<ParsedInput, 'name' | 'stores' | 'pack'> | 'stores' | null = null
  const tokenWords: Record<string, string[]> = {}
  const storeEntries: string[][] = []

  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    const sigil = word[0]

    if (sigil === FIELD_SIGILS.ean) {
      currentField = null
      const read = readEan([word.slice(1), ...words.slice(i + 1)])
      if (read) {
        result.ean ??= read.ean
        i += read.taken
      }
    } else if (
      sigil === FIELD_SIGILS.pack &&
      opensPack(word.slice(1), words[i + 1])
    ) {
      currentField = null
      let pack = readPackText(restore(word.slice(1)))
      let taken = 0
      for (
        let k = 1;
        k <= MAX_PACK_WORDS &&
        i + k < words.length &&
        !SIGILS.has(words[i + k][0]);
        k++
      ) {
        const run = [word.slice(1), ...words.slice(i + 1, i + k + 1)]
        const read = readPackText(restore(run.join(' ')))
        if (read) {
          pack = read
          taken = k
        }
      }
      if (result.pack === undefined) result.pack = pack
      i += taken
    } else if (sigil === FIELD_SIGILS.stores) {
      storeEntries.push([word.slice(1)])
      currentField = 'stores'
    } else if (sigil in SINGLE_SIGIL_MAP) {
      const field = SINGLE_SIGIL_MAP[sigil]
      if (!(field in tokenWords)) {
        tokenWords[field] = [word.slice(1)]
      }
      currentField = field
    } else if (currentField === 'stores') {
      storeEntries[storeEntries.length - 1].push(word)
    } else if (currentField) {
      tokenWords[currentField as string].push(word)
    } else {
      nameWords.push(word)
    }
  }

  result.name = restore(nameWords.join(' '))

  for (const [field, parts] of Object.entries(tokenWords)) {
    const value = restore(parts.join(' ')).trim()
    if (value.length > 0) {
      ;(result as unknown as Record<string, unknown>)[field] = value
    }
  }

  result.stores = [
    ...new Set(
      storeEntries
        .map((parts) => restore(parts.join(' ')).trim())
        .filter((s) => s.length > 0),
    ),
  ]

  return result
}
