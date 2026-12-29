import { ANALYTICS_PROVIDER } from '../environment'
import { googleAnalytics } from './google'
import type { AnalyticsProvider } from './provider'

const providers: AnalyticsProvider[] = [googleAnalytics]

export function getAnalyticsProvider(): AnalyticsProvider | undefined {
  return providers.find(({ id }) => id === ANALYTICS_PROVIDER)
}
