import {
  initializeAnalytics,
  isSupported,
  logEvent,
  setAnalyticsCollectionEnabled,
} from 'firebase/analytics'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('firebase/analytics', () => ({
  initializeAnalytics: vi.fn(() => 'analytics'),
  isSupported: vi.fn(async () => true),
  logEvent: vi.fn(),
  setAnalyticsCollectionEnabled: vi.fn(),
}))
vi.mock('../firebase', () => ({ getFirebaseApp: vi.fn(() => 'app') }))

async function freshProvider() {
  vi.resetModules()
  return (await import('./google')).googleAnalytics
}

function arriveFrom(referrer: string) {
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer)
}

function sentConfig() {
  return vi.mocked(initializeAnalytics).mock.calls[0][1]?.config
}

describe('googleAnalytics', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/join/secret-token')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    window.history.pushState({}, '', '/')
  })

  it('never sends the invite token in the page URL', async () => {
    await (await freshProvider()).load()

    expect(sentConfig()?.page_location).toBe(`${window.location.origin}/`)
    expect(JSON.stringify(sentConfig())).not.toContain('secret-token')
  })

  it('drops a referrer from the app itself, which can carry the token', async () => {
    arriveFrom(`${window.location.origin}/i/secret-token`)

    await (await freshProvider()).load()

    expect(sentConfig()?.page_referrer).toBe('')
  })

  it('keeps the referrer of another site', async () => {
    arriveFrom('https://www.example.com/')

    await (await freshProvider()).load()

    expect(sentConfig()?.page_referrer).toBe('https://www.example.com/')
  })

  it('asks for consent and turns the advertising signals off', async () => {
    const provider = await freshProvider()
    await provider.load()

    expect(provider.needsConsent).toBe(true)
    expect(sentConfig()).toMatchObject({
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    })
  })

  it('sends no page view on its own when it starts', async () => {
    await (await freshProvider()).load()

    expect(sentConfig()?.send_page_view).toBe(false)
  })

  it('tracks, stops and resumes through one Firebase client', async () => {
    const provider = await freshProvider()
    const client = await provider.load()
    await provider.load()

    client.track('waitlist_view')
    client.stop()
    client.resume()

    expect(initializeAnalytics).toHaveBeenCalledOnce()
    expect(logEvent).toHaveBeenCalledWith('analytics', 'waitlist_view')
    expect(vi.mocked(setAnalyticsCollectionEnabled).mock.calls).toEqual([
      ['analytics', false],
      ['analytics', true],
    ])
  })

  it('does not start in a browser Firebase does not support', async () => {
    vi.mocked(isSupported).mockResolvedValue(false)

    await expect((await freshProvider()).load()).rejects.toThrow()
    expect(initializeAnalytics).not.toHaveBeenCalled()
  })

  it('retries loading after an earlier failure', async () => {
    vi.mocked(isSupported)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
    const provider = await freshProvider()

    await expect(provider.load()).rejects.toThrow()
    await provider.load()

    expect(initializeAnalytics).toHaveBeenCalledOnce()
  })

  it('forgets its own cookies and no others', async () => {
    document.cookie = '_ga=1; path=/'
    document.cookie = '_ga_ABC=1; path=/'
    document.cookie = 'other=1; path=/'

    ;(await freshProvider()).forget()

    expect(document.cookie).toBe('other=1')
    document.cookie = 'other=; path=/; max-age=0'
  })

  it('also forgets a cookie set on a parent domain', async () => {
    vi.stubGlobal('location', { hostname: 'app.example.es' })
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('_ga=1')
    const write = vi.spyOn(document, 'cookie', 'set')

    ;(await freshProvider()).forget()

    expect(write).toHaveBeenCalledWith(
      '_ga=; path=/; domain=example.es; max-age=0',
    )
    expect(write).not.toHaveBeenCalledWith(
      expect.stringContaining('domain=es;'),
    )
  })
})
