import { type ContentUnit, type PackFormat, readUnit } from './itemCost'

const FIGURE = new Intl.NumberFormat('es-ES', {
  useGrouping: false,
  maximumFractionDigits: 3,
})

const UNIT_TEXT: Record<ContentUnit, string> = {
  g: 'g',
  kg: 'kg',
  ml: 'ml',
  cl: 'cl',
  dl: 'dl',
  l: 'L',
}

function unitText(unit: ContentUnit, caps: boolean): string {
  return caps ? UNIT_TEXT[unit].toUpperCase() : UNIT_TEXT[unit]
}

export function formatContent(
  content: number,
  unit: ContentUnit,
  caps = false,
): string {
  return `${FIGURE.format(content)} ${unitText(unit, caps)}`
}

export function formatPack(pack: PackFormat, caps = false): string {
  if (pack.content == null || pack.unit == null) {
    return caps ? `PACK DE ${pack.count}` : `pack de ${pack.count}`
  }
  const content = formatContent(pack.content, pack.unit, caps)
  return pack.count > 1 ? `${pack.count} × ${content}` : content
}

export type PackWeight =
  | { kind: 'empty' }
  | { kind: 'weight'; content: number; unit: ContentUnit }
  | { kind: 'invalid' }

const MIN_CONTENT = 0.001
const MAX_CONTENT = 100_000

export function readPackWeight(text: string): PackWeight {
  const trimmed = text.trim()
  if (trimmed === '') return { kind: 'empty' }
  const m = trimmed.match(/^(\d+(?:[.,]\d+)?)\s*(\p{L}+\.?)$/u)
  if (!m || /^[1-9]\d{0,2}\.\d{3}$/.test(m[1])) return { kind: 'invalid' }
  const content = parseFloat(m[1].replace(',', '.'))
  const unit = readUnit(m[2])
  if (unit == null || content < MIN_CONTENT || content > MAX_CONTENT) {
    return { kind: 'invalid' }
  }
  return { kind: 'weight', content, unit }
}

export function readPackCount(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === '') return 1
  if (!/^\d+$/.test(trimmed)) return null
  const n = Number(trimmed)
  return n >= 1 && n <= 1000 ? n : null
}

export function packFromFields(
  countText: string,
  weightText: string,
): PackFormat | null | undefined {
  const count = readPackCount(countText)
  const weight = readPackWeight(weightText)
  if (count == null || weight.kind === 'invalid') return undefined
  if (weight.kind === 'empty') {
    return count === 1 ? null : { count, content: null, unit: null }
  }
  return { count, content: weight.content, unit: weight.unit }
}

export function packWeightText(pack: PackFormat | null): string {
  if (pack?.content == null || pack.unit == null) return ''
  return formatContent(pack.content, pack.unit)
}

export function samePack(a: PackFormat | null, b: PackFormat | null): boolean {
  if (a == null || b == null) return a == b
  return (
    a.count === b.count &&
    (a.content ?? null) === (b.content ?? null) &&
    (a.unit ?? null) === (b.unit ?? null)
  )
}
