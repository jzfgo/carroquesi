import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { getLists } from '../lib/api'
import { dashboardCacheWriter, loadDashboardCache } from '../lib/dashboardCache'
import type { ApiList } from '../types'

function loadOrder(userId: string): string[] | null {
  try {
    const raw = localStorage.getItem(`list-order-${userId}`)
    return raw ? (JSON.parse(raw) as string[]) : null
  } catch {
    return null
  }
}

function saveOrder(userId: string, ids: string[]) {
  localStorage.setItem(`list-order-${userId}`, JSON.stringify(ids))
}

function applyOrder(lists: ApiList[], order: string[] | null): ApiList[] {
  if (!order) return lists
  const map = new Map(lists.map((l) => [l.id, l]))
  const sorted = order.flatMap((id) => (map.has(id) ? [map.get(id)!] : []))
  const rest = lists.filter((l) => !order.includes(l.id))
  return [...sorted, ...rest]
}

export function useLists() {
  const { user, getToken } = useAuth()
  const [lists, setLists] = useState<ApiList[] | null>(null)
  const [fetchError, setFetchError] = useState(false)
  const [settled, setSettled] = useState(false)
  const latestRead = useRef(0)

  const refetch = useCallback(async () => {
    const read = ++latestRead.current
    const cached = loadDashboardCache(user!.id)
    const saveCache = dashboardCacheWriter(user!.id)
    if (cached) {
      setLists(applyOrder(cached, loadOrder(user!.id)))
    } else {
      setLists(null)
      setFetchError(false)
    }
    try {
      const data = (await getLists(getToken)) as ApiList[]
      if (read !== latestRead.current) return
      setLists(applyOrder(data, loadOrder(user!.id)))
      saveCache(data)
    } catch {
      if (read !== latestRead.current) return
      if (!cached) setFetchError(true)
    }
    setSettled(true)
  }, [getToken, user])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: shows cached data synchronously while fresh fetch is in flight
    void refetch()
  }, [refetch])

  const reorder = useCallback(
    (move: (lists: ApiList[]) => ApiList[]) => {
      setLists((prev) => {
        if (!prev) return prev
        const next = move(prev)
        saveOrder(
          user!.id,
          next.map((l) => l.id),
        )
        return next
      })
    },
    [user],
  )

  return { lists, fetchError, settled, refetch, reorder }
}
