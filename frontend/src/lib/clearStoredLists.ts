import { clearDashboardCaches } from './dashboardCache'
import { clearDismissals } from './dismissedSuggestions'
import { clearListCopies } from './listStore'

export function clearStoredLists(): void {
  void clearListCopies()
  clearDashboardCaches()
  clearDismissals()
}
