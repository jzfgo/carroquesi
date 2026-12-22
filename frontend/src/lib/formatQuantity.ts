const UNITS: Record<string, string> = {
  u: 'UD',
  ud: 'UD',
  uds: 'UD',
  unidad: 'UD',
  unidades: 'UD',
  g: 'G',
  gr: 'G',
  grs: 'G',
  gramo: 'G',
  gramos: 'G',
  kg: 'KG',
  kgs: 'KG',
  kilo: 'KG',
  kilos: 'KG',
  kilogramo: 'KG',
  kilogramos: 'KG',
  l: 'L',
  litro: 'L',
  litros: 'L',
  ml: 'ML',
  cl: 'CL',
  dl: 'DL',
}

function parse(quantity: string): { value: string; unit: string } | null {
  const m = quantity.trim().match(/^(\d+(?:[.,]\d+)?)\s*(\p{L}+\.?)?$/u)
  if (!m) return null
  const value = m[1].replace('.', ',')
  const rawUnit = m[2]?.replace(/\.$/, '').toLowerCase()
  const unit = rawUnit ? (UNITS[rawUnit] ?? rawUnit.toUpperCase()) : 'UD'
  return { value, unit }
}

export function formatQuantity(quantity: string): string {
  const p = parse(quantity)
  return p ? `${p.value} ${p.unit}` : quantity
}

export function formatQuantityInline(quantity: string): string {
  const p = parse(quantity)
  if (!p) return quantity
  return `${p.value} ${p.unit === 'L' ? 'L' : p.unit.toLowerCase()}`
}

export function formatQuantityColumn(quantity: string): string {
  const p = parse(quantity)
  if (!p) return quantity
  return p.unit === 'UD' ? p.value : `${p.value} ${p.unit}`
}
