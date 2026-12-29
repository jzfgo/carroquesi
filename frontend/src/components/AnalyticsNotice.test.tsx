import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useScreenAnalytics } from '../hooks/useScreenAnalytics'
import { getAnalyticsProvider } from '../lib/analytics'
import type {
  AnalyticsClient,
  AnalyticsProvider,
} from '../lib/analytics/provider'
import { AnalyticsNotice } from './AnalyticsNotice'

vi.mock('../lib/analytics', () => ({ getAnalyticsProvider: vi.fn() }))

function Screen() {
  const analytics = useScreenAnalytics('some_view')
  return analytics && <AnalyticsNotice {...analytics} />
}

let client: AnalyticsClient
let provider: AnalyticsProvider

function useProvider(overrides: Partial<AnalyticsProvider> = {}) {
  client = { resume: vi.fn(), track: vi.fn(), stop: vi.fn() }
  provider = {
    id: 'fake',
    name: 'Fake Analytics',
    privacyUrl: 'https://example.com/privacy',
    needsConsent: true,
    load: vi.fn(async () => client),
    forget: vi.fn(),
    ...overrides,
  }
  vi.mocked(getAnalyticsProvider).mockReturnValue(provider)
}

async function renderScreen() {
  const view = render(<Screen />)
  await act(async () => undefined)
  return view
}

async function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
  await act(async () => undefined)
}

const notice = () => screen.queryByRole('region', { name: 'Aviso de cookies' })

describe('AnalyticsNotice', () => {
  beforeEach(() => {
    localStorage.clear()
    useProvider()
  })

  it('shows nothing when no provider is configured', async () => {
    vi.mocked(getAnalyticsProvider).mockReturnValue(undefined)
    const { container } = await renderScreen()

    expect(container).toBeEmptyDOMElement()
  })

  it('names the provider and loads nothing before an answer', async () => {
    await renderScreen()

    expect(notice()).toHaveTextContent('Fake Analytics')
    expect(provider.load).not.toHaveBeenCalled()
  })

  it('tracks the view once accepted, and again on the next visit without asking', async () => {
    const { unmount } = await renderScreen()
    await press('Aceptar')

    expect(client.track).toHaveBeenCalledExactlyOnceWith('some_view')
    expect(provider.forget).not.toHaveBeenCalled()
    expect(notice()).toBeNull()

    unmount()
    await renderScreen()

    expect(client.track).toHaveBeenCalledTimes(2)
    expect(notice()).toBeNull()
  })

  it('loads nothing once declined, nor on the next visit', async () => {
    const { unmount } = await renderScreen()
    await press('Rechazar')
    unmount()
    await renderScreen()

    expect(provider.load).not.toHaveBeenCalled()
    expect(notice()).toBeNull()
  })

  it('stops and forgets when the permission is withdrawn', async () => {
    await renderScreen()
    await press('Aceptar')
    await press('Cambiar cookies')
    await press('Rechazar')

    expect(client.stop).toHaveBeenCalledOnce()
    expect(provider.forget).toHaveBeenCalledOnce()
  })

  it('stops measuring when the screen goes away', async () => {
    const { unmount } = await renderScreen()
    await press('Aceptar')
    unmount()

    expect(client.stop).toHaveBeenCalledOnce()
  })

  it('stops a provider that loads after the screen went away', async () => {
    let finishLoading: (loaded: AnalyticsClient) => void = () => {}
    useProvider({
      load: vi.fn(
        () =>
          new Promise<AnalyticsClient>((resolve) => {
            finishLoading = resolve
          }),
      ),
    })
    const { unmount } = await renderScreen()
    await press('Aceptar')
    unmount()
    await act(async () => finishLoading(client))

    expect(client.track).not.toHaveBeenCalled()
    expect(client.stop).toHaveBeenCalledOnce()
    expect(provider.forget).not.toHaveBeenCalled()
  })

  it('stops and forgets a provider that loads after permission is withdrawn', async () => {
    let finishLoading: (loaded: AnalyticsClient) => void = () => {}
    useProvider({
      load: vi.fn(
        () =>
          new Promise<AnalyticsClient>((resolve) => {
            finishLoading = resolve
          }),
      ),
    })
    await renderScreen()
    await press('Aceptar')
    await press('Cambiar cookies')
    await press('Rechazar')
    vi.mocked(provider.forget).mockClear()
    await act(async () => finishLoading(client))

    expect(client.track).not.toHaveBeenCalled()
    expect(client.stop).toHaveBeenCalledOnce()
    expect(provider.forget).toHaveBeenCalledOnce()
  })

  it('asks when the stored answer is not one it knows', async () => {
    localStorage.setItem('cqs_analytics_consent_fake', 'maybe')
    await renderScreen()

    expect(notice()).toBeInTheDocument()
  })

  it('asks again when the provider changes', async () => {
    const { unmount } = await renderScreen()
    await press('Aceptar')
    unmount()
    useProvider({ id: 'other' })
    await renderScreen()

    expect(notice()).toBeInTheDocument()
    expect(provider.load).not.toHaveBeenCalled()
  })

  it('tracks without a notice when the provider needs no consent', async () => {
    useProvider({ needsConsent: false })
    const { container } = await renderScreen()

    expect(container).toBeEmptyDOMElement()
    expect(client.track).toHaveBeenCalledExactlyOnceWith('some_view')
  })

  it('ignores a provider that fails to load', async () => {
    useProvider({ load: vi.fn(() => Promise.reject(new Error('blocked'))) })
    await renderScreen()
    await press('Aceptar')

    expect(notice()).toBeNull()
  })
})
