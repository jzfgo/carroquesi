import { afterEach, describe, expect, it, vi } from 'vitest'

async function contactFor(controller: string, email: string) {
  vi.stubEnv('VITE_PRIVACY_CONTROLLER', controller)
  vi.stubEnv('VITE_PRIVACY_EMAIL', email)
  vi.resetModules()
  return (await import('./privacyContact')).getPrivacyContact()
}

describe('getPrivacyContact', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('needs both the name and the email', async () => {
    expect(await contactFor('', 'a@example.com')).toBeNull()
    expect(await contactFor('Ana', '')).toBeNull()
    expect(await contactFor('Ana', 'a@example.com')).toEqual({
      controller: 'Ana',
      email: 'a@example.com',
    })
  })
})
