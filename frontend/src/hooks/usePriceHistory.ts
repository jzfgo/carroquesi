import { useCallback, useEffect, useRef, useState } from 'react'
import { getPriceHistory } from '../lib/api'
import type { PriceHistoryResponse } from '../types'

export function usePriceHistory(
  getToken: () => Promise<string>,
  listId: string,
  itemId: string | null,
) {
  const [loaded, setLoaded] = useState<{
    itemId: string
    history: PriceHistoryResponse
  } | null>(null)
  const latestRef = useRef(0)

  const reload = useCallback((): Promise<PriceHistoryResponse | null> => {
    const request = ++latestRef.current
    if (itemId === null) return Promise.resolve(null)
    return getPriceHistory(getToken, listId, itemId).then(
      (history) => {
        if (request === latestRef.current) setLoaded({ itemId, history })
        return history
      },
      () => null,
    )
  }, [getToken, listId, itemId])

  useEffect(() => {
    void reload()
  }, [reload])

  return {
    history: loaded?.itemId === itemId ? loaded.history : null,
    reload,
  }
}
