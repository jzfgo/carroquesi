import { tripDateInput } from './itemCost'

export const SHORT_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
]

export function formatChartDate(iso: string): string {
  const m = iso.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return '—'
  const day = parseInt(m[3], 10)
  const monthIdx = parseInt(m[2], 10) - 1
  const month = SHORT_MONTHS[monthIdx] ?? ''
  return `${day} ${month}`.trim()
}

export function formatLocalDate(instant: string): string {
  return formatChartDate(tripDateInput(instant))
}
