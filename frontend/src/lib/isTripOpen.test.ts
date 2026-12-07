import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isTripOpen } from './isTripOpen'

const NOW = Date.UTC(2026, 6, 25, 10, 30, 0)

function utc(ms: number): string {
  return new Date(ms).toISOString()
}

describe('isTripOpen', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('a trip whose end is still ahead is open', () => {
    expect(isTripOpen(utc(NOW + 60_000))).toBe(true)
  })

  it('a trip whose end has passed is closed, however recently', () => {
    expect(isTripOpen(utc(NOW - 60_000))).toBe(false)
  })

  it('the exact boundary instant is closed', () => {
    expect(isTripOpen(utc(NOW))).toBe(false)
  })

  it('an item without a trip is never blocked', () => {
    expect(isTripOpen(null)).toBe(true)
    expect(isTripOpen(undefined)).toBe(true)
  })

  it('parses a string that already carries a Z without doubling it', () => {
    expect(isTripOpen(new Date(NOW + 60_000).toISOString())).toBe(true)
    expect(isTripOpen(new Date(NOW - 60_000).toISOString())).toBe(false)
  })

  it('an unparseable instant is closed, not open', () => {
    expect(isTripOpen('not-a-date')).toBe(false)
  })
})
