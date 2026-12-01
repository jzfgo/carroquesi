import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getPurchaseItems,
  getPurchases,
  getReceiptFileUrl,
  getReceiptScans,
  getReceiptThumbUrl,
} from '../lib/api'
import { isTripOpen } from '../lib/isTripOpen'
import type {
  ListItem,
  PurchaseSummary,
  ReceiptFileUrlResult,
  ReceiptScanSummary,
  ReceiptThumbUrlResult,
} from '../types'

const PAGE = 20
const FIRST_PAGE = 12

function notOpenCart(trip: PurchaseSummary): boolean {
  return trip.closed_at != null || !isTripOpen(trip.tears_off_at)
}

interface UseStack {
  trips: PurchaseSummary[]
  total: number
  loading: boolean
  loadingMore: boolean
  hasMore: boolean
  loadMore: () => void
  refetch: () => Promise<void>
  loadItems: (purchaseId: string) => Promise<ListItem[]>
  loadReceiptScans: (purchaseId: string) => Promise<ReceiptScanSummary[]>
  loadReceiptFileUrl: (scanId: string) => Promise<ReceiptFileUrlResult>
  loadReceiptThumbUrl: (scanId: string) => Promise<ReceiptThumbUrlResult>
}

export function useStack(
  listId: string,
  getToken: () => Promise<string>,
): UseStack {
  const [trips, setTrips] = useState<PurchaseSummary[]>([])
  const [total, setTotal] = useState(0)
  const [serverOffset, setServerOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const inFlight = useRef(false)

  const fetchPage = useCallback(
    (at: number) =>
      at === 0
        ? getPurchases(getToken, listId, {
            offset: 0,
            limit: FIRST_PAGE,
            includeItems: true,
          })
        : getPurchases(getToken, listId, { offset: at, limit: PAGE }),
    [getToken, listId],
  )

  const applyFirstPage = useCallback(
    (page: { purchases: PurchaseSummary[]; total: number }) => {
      setTrips(page.purchases.filter(notOpenCart))
      setTotal(page.total)
      setServerOffset(page.purchases.length)
    },
    [],
  )

  useEffect(() => {
    let cancelled = false
    fetchPage(0)
      .then((page) => {
        if (!cancelled) applyFirstPage(page)
      })
      .catch(() => {
        if (!cancelled) setTrips([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [fetchPage, applyFirstPage])

  const refetch = useCallback(
    () =>
      fetchPage(0)
        .then(applyFirstPage)
        .catch(() => undefined),
    [fetchPage, applyFirstPage],
  )

  const hasMore = serverOffset < total

  const loadMore = useCallback(() => {
    if (inFlight.current || serverOffset >= total) return
    inFlight.current = true
    setLoadingMore(true)
    fetchPage(serverOffset)
      .then((page) => {
        setTrips((prev) => [...prev, ...page.purchases.filter(notOpenCart)])
        setTotal(page.total)
        setServerOffset((prev) => prev + page.purchases.length)
      })
      .catch(() => undefined)
      .finally(() => {
        inFlight.current = false
        setLoadingMore(false)
      })
  }, [fetchPage, serverOffset, total])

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
    trips,
    total,
    loading,
    loadingMore,
    hasMore,
    loadMore,
    refetch,
    loadItems,
    loadReceiptScans,
    loadReceiptFileUrl,
    loadReceiptThumbUrl,
  }
}
