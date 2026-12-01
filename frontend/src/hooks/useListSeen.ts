import { useEffect } from 'react'
import { markListSeen } from '../lib/api'

export function useListSeen(listId: string, getToken: () => Promise<string>) {
  useEffect(() => {
    const markSeen = () => {
      if (document.visibilityState !== 'visible') return
      void markListSeen(getToken, listId).catch(() => undefined)
      void navigator.serviceWorker?.ready
        .then((reg) => reg.getNotifications({ tag: `list-${listId}` }))
        .then((notes) => notes.forEach((n) => n.close()))
        .catch(() => undefined)
    }

    markSeen()
    document.addEventListener('visibilitychange', markSeen)
    return () => document.removeEventListener('visibilitychange', markSeen)
  }, [listId, getToken])
}
