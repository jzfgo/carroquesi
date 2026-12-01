const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i

export function parseServerInstant(value: string): Date {
  return new Date(HAS_OFFSET.test(value) ? value : value + 'Z')
}

export function compareServerInstants(a: string, b: string): number {
  return parseServerInstant(a).getTime() - parseServerInstant(b).getTime()
}
