export const FIREBASE_API_KEY = import.meta.env.VITE_FIREBASE_API_KEY
export const FIREBASE_AUTH_DOMAIN = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN
export const FIREBASE_PROJECT_ID = import.meta.env.VITE_FIREBASE_PROJECT_ID
export const FIREBASE_STORAGE_BUCKET = import.meta.env
  .VITE_FIREBASE_STORAGE_BUCKET
export const FIREBASE_MESSAGING_SENDER_ID = import.meta.env
  .VITE_FIREBASE_MESSAGING_SENDER_ID
export const FIREBASE_APP_ID = import.meta.env.VITE_FIREBASE_APP_ID
export const FIREBASE_MEASUREMENT_ID = import.meta.env
  .VITE_FIREBASE_MEASUREMENT_ID

export const FIREBASE_VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY

export const BACKEND_URL = (
  import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'
).replace(/\/$/, '')

export const DEV_USER_ID = import.meta.env.VITE_DEV_USER_ID

export const IS_WAITLIST_ENABLED =
  import.meta.env.VITE_WAITLIST_ENABLED === 'true'

export const ENVIRONMENT_LABEL = import.meta.env.VITE_ENVIRONMENT_LABEL

export const ANALYTICS_PROVIDER = import.meta.env.VITE_ANALYTICS_PROVIDER

export const PRIVACY_CONTROLLER = import.meta.env.VITE_PRIVACY_CONTROLLER
export const PRIVACY_EMAIL = import.meta.env.VITE_PRIVACY_EMAIL
