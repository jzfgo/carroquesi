const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i

export function parseServerInstant(value: string): Date {
  return new Date(HAS_OFFSET.test(value) ? value : value + 'Z')
}

function microsecondsOf(value: string): number {
  const fraction = /\.(\d+)/.exec(value)?.[1] ?? ''
  return Number(fraction.padEnd(6, '0'))
}

export function compareServerInstants(a: string, b: string): number {
  return (
    parseServerInstant(a).getTime() - parseServerInstant(b).getTime() ||
    microsecondsOf(a) - microsecondsOf(b)
  )
}
