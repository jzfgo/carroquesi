import { clearDashboardCaches } from './dashboardCache'
import { clearDismissals } from './dismissedSuggestions'
import { clearListCaches } from './listCache'

export function clearStoredLists(): void {
  clearListCaches()
  clearDashboardCaches()
  clearDismissals()
}
