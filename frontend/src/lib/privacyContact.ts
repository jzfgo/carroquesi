import { PRIVACY_CONTROLLER, PRIVACY_EMAIL } from './environment'

export interface PrivacyContact {
  controller: string
  email: string
}

export const PRIVACY_PATH = '/privacy'

export function getPrivacyContact(): PrivacyContact | null {
  if (!PRIVACY_CONTROLLER || !PRIVACY_EMAIL) return null
  return { controller: PRIVACY_CONTROLLER, email: PRIVACY_EMAIL }
}
