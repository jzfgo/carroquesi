import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { getMe } from '../lib/api'
import { useAuth } from './AuthContext'

interface FeatureFlagsContextValue {
  isEnabled: (flag: string) => boolean
}

const FeatureFlagsContext = createContext<FeatureFlagsContextValue | null>(null)

// eslint-disable-next-line react-refresh/only-export-components
export function useFeatureFlags(): FeatureFlagsContextValue {
  const ctx = useContext(FeatureFlagsContext)
  if (!ctx)
    throw new Error('useFeatureFlags must be used within FeatureFlagsProvider')
  return ctx
}

export function FeatureFlagsProvider({ children }: { children: ReactNode }) {
  const { user, getToken } = useAuth()
  const getTokenRef = useRef(getToken)
  useEffect(() => {
    getTokenRef.current = getToken
  }, [getToken])

  const [polledFlags, setPolledFlags] = useState<string[] | null>(null)

  const [trackedUserId, setTrackedUserId] = useState<string | undefined>(
    user?.id,
  )
  if (trackedUserId !== user?.id) {
    setTrackedUserId(user?.id)
    setPolledFlags(null)
  }

  useEffect(() => {
    if (!user) return

    const poll = () =>
      getMe(getTokenRef.current)
        .then((data) =>
          setPolledFlags((data as { features?: string[] }).features ?? []),
        )
        .catch(() => undefined)

    const id = setInterval(poll, 60_000)
    return () => clearInterval(id)
  }, [user])

  const isEnabled = useCallback(
    (flag: string) => (polledFlags ?? user?.features ?? []).includes(flag),
    [polledFlags, user],
  )

  return (
    <FeatureFlagsContext.Provider value={{ isEnabled }}>
      {children}
    </FeatureFlagsContext.Provider>
  )
}
