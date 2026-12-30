import {
  signOut as firebaseSignOut,
  getIdToken,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User as FirebaseUser,
} from 'firebase/auth'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  ApiError,
  setClassifyConsent,
  setReceiptConsent,
  syncUser,
} from '../lib/api'
import {
  clearCachedUser,
  loadCachedUser,
  saveCachedUser,
  type AuthUser,
  type Consent,
} from '../lib/cachedUser'
import { clearStoredLists } from '../lib/clearStoredLists'
import { DEV_USER_ID } from '../lib/environment'
import { getFirebaseAuth } from '../lib/firebase'
import { disablePush, syncPushToken } from '../lib/push'

interface AuthContextValue {
  user: AuthUser | null
  getToken: () => Promise<string>
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  loading: boolean
  isWaitlisted: boolean
  recordReceiptConsent: (consent: 'granted' | 'declined') => Promise<void>
  recordClassifyConsent: (consent: 'granted' | 'declined') => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

const SYNC_RETRY_MS = 5000

function isWaitlistAnswer(err: ApiError): boolean {
  if (err.status !== 403) return false
  try {
    return (
      (JSON.parse(err.message) as { detail?: unknown }).detail === 'waitlist'
    )
  } catch {
    return false
  }
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [isWaitlisted, setIsWaitlisted] = useState(false)
  const firebaseUserRef = useRef<FirebaseUser | null>(null)

  useEffect(() => {
    if (DEV_USER_ID) {
      const getToken = async () => 'dev-bypass'
      syncUser(getToken)
        .then((data) => {
          const d = data as {
            id: string
            display_name: string
            photo_url: string | null
            email: string
            features?: string[]
            receipt_consent?: Consent
            classify_consent?: Consent
          }
          setUser({
            id: d.id,
            displayName: d.display_name,
            photoUrl: d.photo_url,
            email: d.email,
            features: d.features ?? [],
            receiptConsent: d.receipt_consent ?? null,
            classifyConsent: d.classify_consent ?? null,
          })
        })
        .catch(() => {})
        .finally(() => setLoading(false))
      return
    }

    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let disposed = false

    const sync = async (fbUser: FirebaseUser) => {
      clearTimeout(retryTimer)
      try {
        const data = (await syncUser(() => getIdToken(fbUser, false))) as {
          id: string
          display_name: string
          photo_url: string | null
          email: string
          features?: string[]
          receipt_consent?: Consent
          classify_consent?: Consent
        }
        if (disposed || firebaseUserRef.current !== fbUser) return
        const synced: AuthUser = {
          id: data.id,
          displayName: data.display_name,
          photoUrl: data.photo_url,
          email: data.email,
          features: data.features ?? [],
          receiptConsent: data.receipt_consent ?? null,
          classifyConsent: data.classify_consent ?? null,
        }
        saveCachedUser(fbUser.uid, synced)
        setUser(synced)
        setIsWaitlisted(false)
        setLoading(false)
      } catch (err) {
        if (disposed || firebaseUserRef.current !== fbUser) return
        if (
          err instanceof ApiError &&
          (err.status === 401 || err.status === 403)
        ) {
          clearCachedUser()
          setUser(null)
          setIsWaitlisted(isWaitlistAnswer(err))
          setLoading(false)
          return
        }
        const cached = loadCachedUser(fbUser.uid)
        if (cached) {
          setUser((prev) => prev ?? cached)
          setLoading(false)
        }
        clearTimeout(retryTimer)
        retryTimer = setTimeout(() => void sync(fbUser), SYNC_RETRY_MS)
      }
    }

    const unsubscribe = onAuthStateChanged(getFirebaseAuth(), (fbUser) => {
      firebaseUserRef.current = fbUser
      clearTimeout(retryTimer)
      if (fbUser) {
        setLoading(true)
        void sync(fbUser)
      } else {
        clearCachedUser()
        setUser(null)
        setIsWaitlisted(false)
        setLoading(false)
      }
    })
    return () => {
      disposed = true
      clearTimeout(retryTimer)
      unsubscribe()
    }
  }, [])

  const getToken = useCallback(async (): Promise<string> => {
    if (DEV_USER_ID) return 'dev-bypass'
    if (!firebaseUserRef.current) throw new Error('Not authenticated')
    return getIdToken(firebaseUserRef.current, false)
  }, [])

  const signedOut = !loading && !user
  useEffect(() => {
    if (signedOut) clearStoredLists()
  }, [signedOut])

  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    void syncPushToken(getToken)
  }, [userId, getToken])

  const storeUser = useCallback((change: Partial<AuthUser>) => {
    setUser((prev) => {
      if (!prev) return prev
      const next = { ...prev, ...change }
      const uid = firebaseUserRef.current?.uid
      if (uid) saveCachedUser(uid, next)
      return next
    })
  }, [])

  const recordReceiptConsent = useCallback(
    async (consent: 'granted' | 'declined') => {
      await setReceiptConsent(getToken, consent)
      storeUser({ receiptConsent: consent })
    },
    [getToken, storeUser],
  )

  const recordClassifyConsent = useCallback(
    async (consent: 'granted' | 'declined') => {
      await setClassifyConsent(getToken, consent)
      storeUser({ classifyConsent: consent })
    },
    [getToken, storeUser],
  )

  const signIn = async () => {
    await signInWithPopup(getFirebaseAuth(), new GoogleAuthProvider())
  }

  const signOut = async () => {
    await disablePush(getToken).catch(() => undefined)
    await firebaseSignOut(getFirebaseAuth())
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        getToken,
        signIn,
        signOut,
        loading,
        isWaitlisted,
        recordReceiptConsent,
        recordClassifyConsent,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
