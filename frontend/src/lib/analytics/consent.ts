export type AnalyticsConsent = 'granted' | 'declined'

const keyFor = (providerId: string) => `cqs_analytics_consent_${providerId}`

export function loadConsent(providerId: string): AnalyticsConsent | null {
  try {
    const raw = localStorage.getItem(keyFor(providerId))
    return raw === 'granted' || raw === 'declined' ? raw : null
  } catch {
    return null
  }
}

export function saveConsent(
  providerId: string,
  consent: AnalyticsConsent,
): void {
  try {
    localStorage.setItem(keyFor(providerId), consent)
  } catch {
    return
  }
}
