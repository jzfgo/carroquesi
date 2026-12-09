import type { ContentUnit, PackFormat } from './itemCost'

const NUM = String.raw`(\d+(?:[.,]\d+)?)`
const UNIT = 'kgs?|kilos?|grs?|gramos?|g|ml|cl|dl|lts?|litros?|l'

const COUNT_AND_CONTENT = new RegExp(
  String.raw`^(?:pack\s*(?:de\s*)?)?(\d+)\s*[x×]\s*${NUM}\s*(${UNIT})\.?$`,
  'i',
)
const CONTENT = new RegExp(String.raw`^${NUM}\s*(${UNIT})\.?$`, 'i')
const COUNT =
  /^(?:pack\s*(?:de\s*)?(\d+)|(\d+)\s*(?:uds?|unidades)\.?|[x×]\s*(\d+)|(\d+))$/i

const UNITS: Record<string, ContentUnit> = {
  kg: 'kg',
  kgs: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  g: 'g',
  gr: 'g',
  grs: 'g',
  gramo: 'g',
  gramos: 'g',
  ml: 'ml',
  cl: 'cl',
  dl: 'dl',
  l: 'l',
  lt: 'l',
  lts: 'l',
  litro: 'l',
  litros: 'l',
}

const THOUSANDS = /^[1-9]\d{0,2}\.\d{3}$/

const MAX_COUNT = 1000
const MIN_CONTENT = 0.001
const MAX_CONTENT = 100_000

function pack(
  count: number,
  content: string | null,
  unit: string | null,
): PackFormat | null {
  if (count < 1 || count > MAX_COUNT) return null
  if (content == null || unit == null) {
    return count > 1 ? { count, content: null, unit: null } : null
  }
  if (THOUSANDS.test(content)) return null
  const figure = parseFloat(content.replace(',', '.'))
  if (figure < MIN_CONTENT || figure > MAX_CONTENT) return null
  return { count, content: figure, unit: UNITS[unit.toLowerCase()] }
}

export function readPackText(text: string): PackFormat | null {
  const trimmed = text.trim()
  let m = trimmed.match(COUNT_AND_CONTENT)
  if (m) return pack(Number(m[1]), m[2], m[3])
  m = trimmed.match(CONTENT)
  if (m) return pack(1, m[1], m[2])
  m = trimmed.match(COUNT)
  if (m) return pack(Number(m.slice(1).find(Boolean)), null, null)
  return null
}
