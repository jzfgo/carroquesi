import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getPurchaseItems,
  getPurchases,
  getReceiptFileUrl,
  getReceiptScans,
  getReceiptThumbUrl,
  searchPurchases,
} from '../lib/api'
import type {
  ListItem,
  PurchaseSearchTrip,
  PurchaseSummary,
  ReceiptFileUrlResult,
  ReceiptScanSummary,
  ReceiptThumbUrlResult,
} from '../types'

const PAGE = 20
const FIRST_PAGE = 12
const MAX_PAGE = 100
const SEARCH_DEBOUNCE_MS = 300

interface LoadedTrips {
  listId: string
  trips: PurchaseSummary[]
  total: number
}

export interface TripStack {
  trips: PurchaseSummary[]
  total: number
  loading: boolean
  hasMore: boolean
  loadMore: () => void
  refresh: () => Promise<void>
  needsRefresh: () => boolean
  searchQuery: string
  searchResults: PurchaseSearchTrip[]
  searchHits: number | null
  loadItems: (purchaseId: string) => Promise<ListItem[]>
  loadReceiptScans: (purchaseId: string) => Promise<ReceiptScanSummary[]>
  loadReceiptFileUrl: (scanId: string) => Promise<ReceiptFileUrlResult>
  loadReceiptThumbUrl: (scanId: string) => Promise<ReceiptThumbUrlResult>
}

function uniqueById(trips: PurchaseSummary[]): PurchaseSummary[] {
  return [...new Map(trips.map((t) => [t.id, t])).values()]
}

function windowSize(loaded: LoadedTrips | null, total: number): number {
  if (loaded === null || loaded.trips.length < FIRST_PAGE) return FIRST_PAGE
  return loaded.trips.length + Math.max(0, total - loaded.total)
}

export function useStack(
  listId: string,
  getToken: () => Promise<string>,
  query = '',
): TripStack {
  const [loaded, setLoaded] = useState<LoadedTrips | null>(null)
  const loadedRef = useRef<LoadedTrips | null>(null)
  const openListId = useRef(listId)
  const refreshSeq = useRef(0)
  const appliedRefresh = useRef(0)
  const firstReadFailed = useRef(false)
  const loadingMoreFrom = useRef<LoadedTrips | null>(null)

  const searchQuery = query.trim()
  const searchKey = `${listId}:${searchQuery}`
  const [search, setSearch] = useState<{
    key: string
    results: PurchaseSearchTrip[]
  } | null>(null)
  const activeSearch = useRef({ key: searchKey, query: searchQuery })
  const searchSeq = useRef(0)
  const appliedSearch = useRef(0)

  const commit = useCallback((next: LoadedTrips) => {
    loadedRef.current = next
    setLoaded(next)
  }, [])

  const readLoadedTrips = useCallback(async () => {
    const seq = ++refreshSeq.current
    const trips: PurchaseSummary[] = []
    let total = 0
    for (;;) {
      const missing = windowSize(loadedRef.current, total) - trips.length
      if (missing <= 0) break
      const limit = Math.min(MAX_PAGE, missing)
      const page = await getPurchases(getToken, listId, {
        offset: trips.length,
        limit,
        includeItems: true,
      })
      if (openListId.current !== listId || seq < appliedRefresh.current) return
      trips.push(...page.purchases)
      total = page.total
      if (page.purchases.length < limit) break
    }
    appliedRefresh.current = seq
    firstReadFailed.current = false
    commit({ listId, trips: uniqueById(trips), total })
  }, [getToken, listId, commit])

  const runSearch = useCallback(async () => {
    const { key, query: q } = activeSearch.current
    if (q === '') return
    const seq = ++searchSeq.current
    const { results } = await searchPurchases(getToken, listId, q)
    if (activeSearch.current.key !== key || seq < appliedSearch.current) return
    appliedSearch.current = seq
    setSearch({ key, results })
  }, [getToken, listId])

  const refresh = useCallback(async () => {
    await Promise.all([readLoadedTrips(), runSearch()])
  }, [readLoadedTrips, runSearch])

  const needsRefresh = useCallback(() => firstReadFailed.current, [])

  useEffect(() => {
    openListId.current = listId
    firstReadFailed.current = false
    if (loadedRef.current?.listId !== listId) loadedRef.current = null
    readLoadedTrips().catch(() => {
      if (openListId.current === listId && loadedRef.current === null) {
        firstReadFailed.current = true
        commit({ listId, trips: [], total: 0 })
      }
    })
  }, [listId, readLoadedTrips, commit])

  useEffect(() => {
    activeSearch.current = { key: searchKey, query: searchQuery }
    if (searchQuery === '') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale results when leaving search
      setSearch(null)
      return
    }
    const id = setTimeout(() => {
      runSearch().catch(() => {
        if (activeSearch.current.key === searchKey) {
          setSearch({ key: searchKey, results: [] })
        }
      })
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(id)
  }, [searchKey, searchQuery, runSearch])

  const current = loaded?.listId === listId ? loaded : null
  const hasMore =
    current !== null &&
    current.trips.length > 0 &&
    current.trips.length < current.total

  const loadMore = useCallback(() => {
    if (current === null || !hasMore || loadingMoreFrom.current === current) {
      return
    }
    loadingMoreFrom.current = current
    getPurchases(getToken, listId, {
      offset: current.trips.length - 1,
      limit: PAGE + 1,
    })
      .then((page) => {
        if (loadedRef.current !== current) return
        const known = new Set(current.trips.map((t) => t.id))
        const added = page.purchases.filter((t) => !known.has(t.id))
        const joinsLoaded = added.length < page.purchases.length
        if (!joinsLoaded) return readLoadedTrips()
        const total = Math.min(current.total, page.total)
        if (added.length === 0 && total === current.total) return
        commit({ ...current, trips: [...current.trips, ...added], total })
      })
      .catch(() => undefined)
      .finally(() => {
        if (loadingMoreFrom.current === current) loadingMoreFrom.current = null
      })
  }, [getToken, listId, current, hasMore, commit, readLoadedTrips])

  const loadItems = useCallback(
    (purchaseId: string) => getPurchaseItems(getToken, listId, purchaseId),
    [getToken, listId],
  )

  const loadReceiptScans = useCallback(
    (purchaseId: string) => getReceiptScans(getToken, listId, purchaseId),
    [getToken, listId],
  )

  const loadReceiptFileUrl = useCallback(
    (scanId: string) => getReceiptFileUrl(getToken, listId, scanId),
    [getToken, listId],
  )

  const loadReceiptThumbUrl = useCallback(
    (scanId: string) => getReceiptThumbUrl(getToken, listId, scanId),
    [getToken, listId],
  )

  return {
    trips: current?.trips ?? [],
    total: current?.total ?? 0,
    loading: current === null,
    hasMore,
    loadMore,
    refresh,
    needsRefresh,
    searchQuery,
    searchResults: search?.results ?? [],
    searchHits: search?.key === searchKey ? search.results.length : null,
    loadItems,
    loadReceiptScans,
    loadReceiptFileUrl,
    loadReceiptThumbUrl,
  }
}
