import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const initializeAppCheck = vi.hoisted(() => vi.fn())

vi.mock('firebase/app', () => ({ initializeApp: vi.fn(() => ({})) }))
vi.mock('firebase/auth', () => ({ getAuth: vi.fn(() => ({})) }))
vi.mock('firebase/app-check', () => ({
  initializeAppCheck,
  ReCaptchaV3Provider: vi.fn(),
}))

async function loadWith(env: {
  IS_DEV: boolean
  RECAPTCHA_SITE_KEY: string
  APPCHECK_DEBUG_TOKEN: string
}) {
  vi.doMock('./environment', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./environment')>()),
    ...env,
  }))
  const { getFirebaseAuth } = await import('./firebase')
  getFirebaseAuth()
}

describe('App Check setup', () => {
  beforeEach(() => {
    vi.resetModules()
    initializeAppCheck.mockClear()
  })

  afterEach(() => {
    delete self.FIREBASE_APPCHECK_DEBUG_TOKEN
  })

  it('starts App Check in production', async () => {
    await loadWith({
      IS_DEV: false,
      RECAPTCHA_SITE_KEY: 'site-key',
      APPCHECK_DEBUG_TOKEN: '',
    })

    expect(initializeAppCheck).toHaveBeenCalledTimes(1)
    expect(self.FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined()
  })

  it('skips App Check in dev without a debug token', async () => {
    await loadWith({
      IS_DEV: true,
      RECAPTCHA_SITE_KEY: 'site-key',
      APPCHECK_DEBUG_TOKEN: '',
    })

    expect(initializeAppCheck).not.toHaveBeenCalled()
  })

  it('starts App Check in dev with the debug token', async () => {
    await loadWith({
      IS_DEV: true,
      RECAPTCHA_SITE_KEY: 'site-key',
      APPCHECK_DEBUG_TOKEN: 'debug-token',
    })

    expect(self.FIREBASE_APPCHECK_DEBUG_TOKEN).toBe('debug-token')
    expect(initializeAppCheck).toHaveBeenCalledTimes(1)
  })

  it('skips App Check in dev with a debug token but no site key', async () => {
    await loadWith({
      IS_DEV: true,
      RECAPTCHA_SITE_KEY: '',
      APPCHECK_DEBUG_TOKEN: 'debug-token',
    })

    expect(initializeAppCheck).not.toHaveBeenCalled()
  })

  it('never sets the debug token in production', async () => {
    await loadWith({
      IS_DEV: false,
      RECAPTCHA_SITE_KEY: 'site-key',
      APPCHECK_DEBUG_TOKEN: 'debug-token',
    })

    expect(self.FIREBASE_APPCHECK_DEBUG_TOKEN).toBeUndefined()
  })
})
