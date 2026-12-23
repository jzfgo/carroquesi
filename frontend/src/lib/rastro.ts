import type { ListItem, PriceHistoryEntry } from '../types'
import { formatChartDate } from './chartDate'
import { formatFigure, unitPriceSuffix } from './formatPrice'

const FULL_MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
]

interface MemberLookup {
  get(id: string): { displayName: string } | undefined
}

type RastroSegment = string | { b: string }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function datePart(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = iso.slice(0, 10)
  return DATE_RE.test(d) ? d : null
}

export function buildRastroSegments(
  item: ListItem,
  members: MemberLookup,
  entries: PriceHistoryEntry[],
): RastroSegment[] {
  const clauses: RastroSegment[][] = []

  const adder = members.get(item.added_by)
  const added = datePart(item.created_at)
  if (added) {
    clauses.push(
      adder?.displayName
        ? [
            'Lo añadió ',
            { b: adder.displayName },
            ` el ${formatChartDate(added)}.`,
          ]
        : [`Añadido el ${formatChartDate(added)}.`],
    )
  }

  const purchases = entries
    .map((e) => datePart(e.purchased_at))
    .filter((d): d is string => d !== null)
    .sort()
  if (purchases.length === 1) {
    clauses.push([`Comprado una vez el ${formatChartDate(purchases[0])}.`])
  } else if (purchases.length > 1) {
    const firstMonth = FULL_MONTHS[parseInt(purchases[0].slice(5, 7), 10) - 1]
    const last = formatChartDate(purchases[purchases.length - 1])
    clauses.push([
      `Comprado ${purchases.length} veces desde ${firstMonth}, la última el ${last}.`,
    ])
  }

  const allPriced = entries.filter(
    (e): e is PriceHistoryEntry & { amount: number } => e.amount !== null,
  )
  const priced = allPriced.filter((e) => !e.reduced)
  const skipped = priced.length < allPriced.length
  const bases = new Set(priced.map((e) => e.price_per))
  if (priced.length > 0 && bases.size === 1) {
    const amounts = priced.map((e) => e.amount)
    const min = Math.min(...amounts)
    const max = Math.max(...amounts)
    const unit = unitPriceSuffix(priced[0].price_per)
    const end = skipped ? ', sin contar precios bajados.' : '.'
    clauses.push(
      min === max
        ? ['Siempre a ', { b: `${formatFigure(min)}\u00a0${unit}` }, end]
        : [
            'Se paga entre ',
            { b: formatFigure(min) },
            ' y ',
            { b: `${formatFigure(max)}\u00a0${unit}` },
            end,
          ],
    )
  }

  return clauses.flatMap((clause, i) => (i === 0 ? clause : [' ', ...clause]))
}

export function buildRastro(
  item: ListItem,
  members: MemberLookup,
  entries: PriceHistoryEntry[],
): string {
  return buildRastroSegments(item, members, entries)
    .map((s) => (typeof s === 'string' ? s : s.b))
    .join('')
}
