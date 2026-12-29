import { useEffect, useState } from 'react'
import { getAnalyticsProvider } from '../lib/analytics'
import {
  loadConsent,
  saveConsent,
  type AnalyticsConsent,
} from '../lib/analytics/consent'
import type { AnalyticsClient } from '../lib/analytics/provider'

export function useScreenAnalytics(event: string) {
  const [provider] = useState(getAnalyticsProvider)
  const [consent, setConsent] = useState(() =>
    provider ? loadConsent(provider.id) : null,
  )
  const [isReopened, setIsReopened] = useState(false)

  const isMeasuring =
    provider !== undefined && (!provider.needsConsent || consent === 'granted')

  useEffect(() => {
    if (!provider || !isMeasuring) return
    let isActive = true
    let client: AnalyticsClient | undefined

    provider
      .load()
      .then((loaded) => {
        if (!isActive) {
          loaded.stop()
          if (loadConsent(provider.id) === 'declined') provider.forget()
          return
        }
        client = loaded
        client.resume()
        client.track(event)
      })
      .catch(() => undefined)

    return () => {
      isActive = false
      client?.stop()
    }
  }, [provider, isMeasuring, event])

  if (!provider?.needsConsent) return null

  return {
    provider,
    isAsking: consent === null || isReopened,
    reopen: () => setIsReopened(true),
    decide: (decision: AnalyticsConsent) => {
      saveConsent(provider.id, decision)
      if (decision === 'declined') provider.forget()
      setConsent(decision)
      setIsReopened(false)
    },
  }
}
