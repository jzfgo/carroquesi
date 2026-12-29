export interface AnalyticsClient {
  resume: () => void
  track: (event: string) => void
  stop: () => void
}

export interface AnalyticsProvider {
  id: string
  name: string
  privacyUrl: string
  needsConsent: boolean
  load: () => Promise<AnalyticsClient>
  forget: () => void
}
