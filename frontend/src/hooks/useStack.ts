import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import {
  getReceiptFileUrl,
  getReceiptThumbUrl,
  searchPurchases,
} from '../lib/api'
import { parseServerInstant } from '../lib/serverInstant'
import { isSettled, tripsOf } from '../lib/tripStack'
import type {
  ListItem,
  PurchaseHeader,
  PurchaseSearchTrip,
  PurchaseSummary,
  ReceiptFileUrlResult,
  ReceiptThumbUrlResult,
} from '../types'

const SEARCH_DEBOUNCE_MS = 300
const SEARCH_RETRY_MS = 5000
const CLOCK_MS = 1000

interface PaintedList {
  cursor: string | null
  purchases: PurchaseHeader[]
  items: ListItem[]
}

export interface TripStack {
  trips: PurchaseSummary[]
  searchQuery: string
  searchResults: PurchaseSearchTrip[]
  searchHits: number | null
  loadReceiptFileUrl: (scanId: string) => Promise<ReceiptFileUrlResult>
  loadReceiptThumbUrl: (scanId: string) => Promise<ReceiptThumbUrlResult>
}

function useSettledTrips(
  purchases: PurchaseHeader[],
  items: ListItem[],
): PurchaseSummary[] {
  const [, repaint] = useReducer((n: number) => n + 1, 0)
  const trips = useMemo(() => tripsOf(purchases, items), [purchases, items])
  const nextTearOff = Math.min(
    ...trips
      .filter((trip) => !isSettled(trip))
      .map((trip) => parseServerInstant(trip.tears_off_at).getTime()),
  )

  useEffect(() => {
    if (nextTearOff === Infinity) return
    const id = setInterval(() => {
      if (Date.now() >= nextTearOff) repaint()
    }, CLOCK_MS)
    return () => clearInterval(id)
  }, [nextTearOff])

  return trips.filter(isSettled)
}

export function useStack(
  listId: string,
  getToken: () => Promise<string>,
  query: string,
  { cursor, purchases, items }: PaintedList,
): TripStack {
  const trips = useSettledTrips(purchases, items)

  const searchQuery = query.trim()
  const searchKey = `${listId}:${searchQuery}`
  const [search, setSearch] = useState<{
    key: string
    results: PurchaseSearchTrip[]
  } | null>(null)

  useEffect(() => {
    if (searchQuery === '') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale results when leaving search
      setSearch(null)
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const run = async () => {
      try {
        const { results } = await searchPurchases(getToken, listId, searchQuery)
        if (!cancelled) setSearch({ key: searchKey, results })
      } catch {
        if (cancelled) return
        setSearch((prev) =>
          prev?.key === searchKey ? prev : { key: searchKey, results: [] },
        )
        timer = setTimeout(() => void run(), SEARCH_RETRY_MS)
      }
    }
    timer = setTimeout(() => void run(), SEARCH_DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [searchKey, searchQuery, listId, getToken, cursor])

  const searchResults = useMemo(() => {
    if (!search) return []
    const onScreen = new Map(items.map((item) => [item.id, item]))
    return search.results
      .map(({ trip, lines }) => ({
        trip,
        lines: lines.flatMap((line) => onScreen.get(line.id) ?? []),
      }))
      .filter(({ lines }) => lines.length > 0)
  }, [search, items])

  const loadReceiptFileUrl = useCallback(
    (scanId: string) => getReceiptFileUrl(getToken, listId, scanId),
    [getToken, listId],
  )

  const loadReceiptThumbUrl = useCallback(
    (scanId: string) => getReceiptThumbUrl(getToken, listId, scanId),
    [getToken, listId],
  )

  return {
    trips,
    searchQuery,
    searchResults,
    searchHits: search?.key === searchKey ? searchResults.length : null,
    loadReceiptFileUrl,
    loadReceiptThumbUrl,
  }
}
