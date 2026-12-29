import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../firebase', () => ({ getFirebaseApp: vi.fn() }))

async function providerFor(value: string) {
  vi.stubEnv('VITE_ANALYTICS_PROVIDER', value)
  vi.resetModules()
  return (await import('.')).getAnalyticsProvider()
}

describe('getAnalyticsProvider', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is off when unset or unknown', async () => {
    expect(await providerFor('')).toBeUndefined()
    expect(await providerFor('nope')).toBeUndefined()
  })

  it('finds the provider by its id', async () => {
    expect((await providerFor('google'))?.name).toBe('Google Analytics')
  })
})
