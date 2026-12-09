const BARE_DATE = /^\d{4}-\d{2}-\d{2}$/

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function localDayIso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function parse(raw: string | null): Date | null {
  if (!raw) return null
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function calendarDay(raw: string | null): string | null {
  if (!raw) return null
  if (BARE_DATE.test(raw)) return raw
  const parsed = parse(raw)
  return parsed ? localDayIso(parsed) : null
}

export function toDateInputValue(raw: string | null): string {
  return calendarDay(raw) ?? ''
}

export function todayInputValue(now: Date = new Date()): string {
  return localDayIso(now)
}

export function withDatePart(raw: string | null, isoDay: string): string {
  const original = parse(raw)
  if (!original || !raw?.includes('T')) return isoDay
  const [y, m, d] = isoDay.split('-').map(Number)
  return new Date(
    y,
    m - 1,
    d,
    original.getHours(),
    original.getMinutes(),
    original.getSeconds(),
    0,
  ).toISOString()
}
