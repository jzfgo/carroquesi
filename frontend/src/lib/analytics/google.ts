import { getFirebaseApp } from '../firebase'
import type { AnalyticsClient, AnalyticsProvider } from './provider'

let client: Promise<AnalyticsClient> | undefined

export const googleAnalytics: AnalyticsProvider = {
  id: 'google',
  name: 'Google Analytics',
  privacyUrl: 'https://policies.google.com/technologies/partner-sites',
  needsConsent: true,
  load: () =>
    (client ??= createClient().catch((e: unknown) => {
      client = undefined
      throw e
    })),
  forget: deleteCookies,
}

async function createClient(): Promise<AnalyticsClient> {
  const {
    initializeAnalytics,
    isSupported,
    logEvent,
    setAnalyticsCollectionEnabled,
  } = await import('firebase/analytics')
  if (!(await isSupported())) throw new Error('Analytics is not supported')

  const analytics = initializeAnalytics(getFirebaseApp(), {
    config: {
      send_page_view: false,
      page_location: `${window.location.origin}/`,
      page_title: 'CarroQueSí',
      page_referrer: externalReferrer(),
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    },
  })

  return {
    resume: () => setAnalyticsCollectionEnabled(analytics, true),
    track: (event) => logEvent(analytics, event),
    stop: () => setAnalyticsCollectionEnabled(analytics, false),
  }
}

function externalReferrer(): string {
  const { referrer } = document
  return referrer.startsWith(`${window.location.origin}/`) ? '' : referrer
}

function deleteCookies(): void {
  const labels = window.location.hostname.split('.')
  const domains = labels.slice(0, -1).map((_, i) => labels.slice(i).join('.'))
  const names = document.cookie
    .split('; ')
    .map((cookie) => cookie.split('=')[0])
    .filter((name) => name === '_ga' || name.startsWith('_ga_'))

  for (const name of names) {
    document.cookie = `${name}=; path=/; max-age=0`
    for (const domain of domains) {
      document.cookie = `${name}=; path=/; domain=${domain}; max-age=0`
    }
  }
}
