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

export function hasSize(pack: PackFormat | null | undefined): boolean {
  return pack != null && (pack.content != null || pack.count > 1)
}

function sizeText(pack: PackFormat, caps: boolean): string | null {
  if (pack.content != null && pack.unit != null) {
    const content = formatContent(pack.content, pack.unit, caps)
    return pack.count > 1 ? `${pack.count} × ${content}` : content
  }
  if (pack.count > 1) {
    return caps ? `PACK DE ${pack.count}` : `pack de ${pack.count}`
  }
  return null
}

export function packSegments(pack: PackFormat, caps = false): string[] {
  const container = pack.container
    ? caps
      ? pack.container.toUpperCase()
      : pack.container
    : null
  return [sizeText(pack, caps), container].filter(
    (segment): segment is string => segment != null,
  )
}

export function formatPack(pack: PackFormat, caps = false): string {
  return packSegments(pack, caps).join(' · ')
}

function readContainer(text: string): string | null {
  const container = text.trim().replace(/\s+/g, ' ').toLowerCase()
  return container === '' ? null : container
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
  containerText = '',
): PackFormat | null | undefined {
  const count = readPackCount(countText)
  const weight = readPackWeight(weightText)
  const container = readContainer(containerText)
  if (count == null || weight.kind === 'invalid') return undefined
  const withContainer = container == null ? {} : { container }
  if (weight.kind === 'empty') {
    return count === 1 && container == null
      ? null
      : { count, content: null, unit: null, ...withContainer }
  }
  return { count, content: weight.content, unit: weight.unit, ...withContainer }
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
    (a.unit ?? null) === (b.unit ?? null) &&
    (a.container ?? null) === (b.container ?? null)
  )
}

export function fromACode(source: string | null | undefined): boolean {
  return source === 'openfoodfacts' || source === 'copied'
}

export function fromTheName(line: {
  pack?: PackFormat | null
  pack_source?: string | null
  pack_container_source?: string | null
}): boolean {
  if (line.pack?.container && line.pack_container_source !== 'name')
    return false
  return hasSize(line.pack)
    ? line.pack_source === 'name'
    : line.pack_container_source === 'name'
}
