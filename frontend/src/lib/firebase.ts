import { initializeApp, type FirebaseApp } from 'firebase/app'
import { getAuth, type Auth } from 'firebase/auth'
import {
  getMessaging,
  isSupported as isMessagingSupported,
  type Messaging,
} from 'firebase/messaging'
import {
  FIREBASE_API_KEY,
  FIREBASE_APP_ID,
  FIREBASE_AUTH_DOMAIN,
  FIREBASE_MEASUREMENT_ID,
  FIREBASE_MESSAGING_SENDER_ID,
  FIREBASE_PROJECT_ID,
  FIREBASE_STORAGE_BUCKET,
} from './environment'

const firebaseConfig = {
  apiKey: FIREBASE_API_KEY,
  authDomain: FIREBASE_AUTH_DOMAIN,
  projectId: FIREBASE_PROJECT_ID,
  storageBucket: FIREBASE_STORAGE_BUCKET,
  messagingSenderId: FIREBASE_MESSAGING_SENDER_ID,
  appId: FIREBASE_APP_ID,
  measurementId: FIREBASE_MEASUREMENT_ID,
}

let app: FirebaseApp | undefined

export function getFirebaseApp(): FirebaseApp {
  return (app ??= initializeApp(firebaseConfig))
}

let auth: Auth | undefined

export function getFirebaseAuth(): Auth {
  return (auth ??= getAuth(getFirebaseApp()))
}

let messagingPromise: Promise<Messaging | null> | undefined

export function getMessagingIfSupported(): Promise<Messaging | null> {
  return (messagingPromise ??= isMessagingSupported().then((ok) =>
    ok ? getMessaging(getFirebaseApp()) : null,
  ))
}
