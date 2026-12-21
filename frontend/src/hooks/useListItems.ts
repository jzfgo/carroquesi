import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ApiError,
  createItem,
  deleteItem,
  getListItems,
  getListMembers,
  getListStores,
  getListUpdatedAt,
  logPrice,
  updateItem,
  updatePrice,
} from '../lib/api'
import { AVATAR_COLORS } from '../lib/avatarColors'
import { categoryName } from '../lib/categories'
import { isOnline } from '../lib/connectivity'
import { foldText } from '../lib/foldText'
import { isTripOpen } from '../lib/isTripOpen'
import { withOwnBrandStore } from '../lib/ownBrands'
import { reconcileItems } from '../lib/reconcileItems'
import { parseServerInstant } from '../lib/serverInstant'
import { storeKey } from '../lib/storeKey'
import type {
  BackendMember,
  ListItem,
  ListStoreEntry,
  Member,
  ParsedInput,
} from '../types'

const DUPLICATE_TOAST = 'Ya está en la lista'
const OFFLINE_TOAST = 'Sin conexión'
const UNPURCHASE_GRACE_MS = 15 * 60 * 1000

type Status = 'loading' | 'error' | 'success'

function withPatch(
  item: ListItem,
  patch: Parameters<typeof updateItem>[3],
): ListItem {
  const { category, ...fields } = patch
  const next = { ...item, ...fields } as ListItem
  if (category === undefined) return next
  const name =
    category === item.category?.id ? item.category.name : categoryName(category)
  return {
    ...next,
    category: { id: category, name: name ?? category },
    category_source: 'typed',
  }
}

function toMember(m: BackendMember, index: number): Member {
  return {
    id: m.user_id,
    displayName: m.display_name,
    initial: m.display_name ? m.display_name[0].toUpperCase() : '?',
    color: AVATAR_COLORS[index % AVATAR_COLORS.length],
    photoUrl: m.photo_url,
  }
}

interface ListCache {
  items: ListItem[]
  members: BackendMember[]
  stores?: ListStoreEntry[]
}

function loadListCache(listId: string): ListCache | null {
  try {
    const raw = localStorage.getItem(`cqs_list_cache_${listId}`)
    return raw ? (JSON.parse(raw) as ListCache) : null
  } catch {
    return null
  }
}

function saveListCache(listId: string, data: ListCache) {
  try {
    localStorage.setItem(`cqs_list_cache_${listId}`, JSON.stringify(data))
  } catch {
    return
  }
}

export function useListItems(
  listId: string,
  getToken: () => Promise<string>,
  showToast: (msg: string) => void,
  onListSuspect?: () => void,
) {
  const [status, setStatus] = useState<Status>('loading')
  const [items, setItems] = useState<ListItem[]>([])
  const [members, setMembers] = useState<Map<string, Member>>(new Map())
  const [storeEntries, setStoreEntries] = useState<ListStoreEntry[]>([])
  const lastUpdatedAt = useRef<string | null>(null)
  const itemsRef = useRef<ListItem[]>(items)
  useEffect(() => {
    itemsRef.current = items
  }, [items])

  const writeClock = useRef(0)
  const writtenAt = useRef(new Map<string, number>())
  const cachedMeta = useRef<{
    listId: string
    members: BackendMember[]
    stores: ListStoreEntry[]
  } | null>(null)
  const rereadOnNextPoll = useRef(false)

  const suspectListGone = useCallback(
    (err: unknown) => {
      if (
        err instanceof ApiError &&
        (err.status === 403 || err.status === 404)
      ) {
        onListSuspect?.()
      }
    },
    [onListSuspect],
  )

  const markWritten = useCallback(
    (...itemIds: string[]) => {
      writeClock.current += 1
      for (const id of itemIds) {
        writtenAt.current.set(`${listId}:${id}`, writeClock.current)
      }
    },
    [listId],
  )

  const beginRead = useCallback(() => {
    const startedAt = writeClock.current
    return (itemId: string) =>
      (writtenAt.current.get(`${listId}:${itemId}`) ?? 0) > startedAt
  }, [listId])

  const fetchAll = useCallback(async () => {
    const cached = loadListCache(listId)
    if (cached) {
      const map = new Map<string, Member>()
      cached.members.forEach((m, i) => map.set(m.user_id, toMember(m, i)))
      setItems(cached.items)
      setMembers(map)
      setStoreEntries(cached.stores ?? [])
      setStatus('success')
    } else {
      setStatus('loading')
    }
    const isLocallyNewer = beginRead()
    try {
      const [rawItems, rawMembers, rawStores, updatedAtData] =
        await Promise.all([
          getListItems(getToken, listId) as Promise<ListItem[]>,
          getListMembers(getToken, listId) as Promise<BackendMember[]>,
          getListStores(getToken, listId) as Promise<ListStoreEntry[]>,
          getListUpdatedAt(getToken, listId),
        ])
      setItems((prev) => {
        const merged = reconcileItems(rawItems, prev, isLocallyNewer)
        if (merged.keptLocal) rereadOnNextPoll.current = true
        return merged.items
      })
      const map = new Map<string, Member>()
      rawMembers.forEach((m, i) => map.set(m.user_id, toMember(m, i)))
      setMembers(map)
      setStoreEntries(rawStores)
      lastUpdatedAt.current = updatedAtData.updated_at
      cachedMeta.current = { listId, members: rawMembers, stores: rawStores }
      setStatus('success')
    } catch {
      if (!cached) setStatus('error')
    }
  }, [listId, getToken, beginRead])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAll()
  }, [fetchAll])

  useEffect(() => {
    const cached = cachedMeta.current
    const itemsAreThisList = items.every((i) => i.list_id === listId)
    if (cached?.listId === listId && itemsAreThisList) {
      saveListCache(listId, {
        items,
        members: cached.members,
        stores: cached.stores,
      })
    }
  }, [items, listId])

  useEffect(() => {
    const poll = async () => {
      if (document.visibilityState === 'hidden') return
      const isLocallyNewer = beginRead()
      try {
        const data = await getListUpdatedAt(getToken, listId)
        const changed =
          lastUpdatedAt.current !== null &&
          data.updated_at !== lastUpdatedAt.current
        if (changed || rereadOnNextPoll.current) {
          const [raw, rawStores] = await Promise.all([
            getListItems(getToken, listId) as Promise<ListItem[]>,
            getListStores(getToken, listId) as Promise<ListStoreEntry[]>,
          ])
          setItems((prev) => {
            const merged = reconcileItems(raw, prev, isLocallyNewer)
            rereadOnNextPoll.current = merged.keptLocal
            return merged.items
          })
          setStoreEntries(rawStores)
          if (cachedMeta.current?.listId === listId) {
            cachedMeta.current.stores = rawStores
          }
        }
        lastUpdatedAt.current = data.updated_at
      } catch (err) {
        suspectListGone(err)
      }
    }

    const id = setInterval(poll, 5000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [listId, getToken, beginRead, suspectListGone])

  const togglePurchased = useCallback(
    async (itemId: string) => {
      if (!isOnline()) {
        showToast(OFFLINE_TOAST)
        return
      }
      const snapshot = itemsRef.current
      const targetItem = snapshot.find((i) => i.id === itemId)
      const prevPurchased = targetItem?.purchased ?? false

      if (prevPurchased && targetItem?.purchased_at) {
        const writtenAt = parseServerInstant(targetItem.updated_at).getTime()
        const withinGrace = Date.now() - writtenAt <= UNPURCHASE_GRACE_MS
        if (!isTripOpen(targetItem.purchase_ends_at) && !withinGrace) {
          showToast('No se puede desmarcar un producto comprado en otro día')
          return
        }
      }

      const nowStr = !prevPurchased ? new Date().toISOString() : null
      setItems(
        snapshot.map((i) =>
          i.id === itemId
            ? {
                ...i,
                purchased: !prevPurchased,
                purchased_at: nowStr,
              }
            : i,
        ),
      )
      markWritten(itemId)
      try {
        await updateItem(getToken, listId, itemId, {
          purchased: !prevPurchased,
        })
      } catch (err) {
        setItems(snapshot)
        showToast('No se pudo actualizar el producto')
        suspectListGone(err)
      } finally {
        markWritten(itemId)
      }
    },
    [getToken, listId, showToast, markWritten, suspectListGone],
  )

  const addItem = useCallback(
    async (parsed: ParsedInput): Promise<ListItem | null> => {
      if (!isOnline()) {
        showToast(OFFLINE_TOAST)
        return null
      }
      const dupKey = (name: string) =>
        foldText(name).replace(/\s+/g, ' ').trim()
      const nameKey = dupKey(parsed.name)
      const isDuplicate = itemsRef.current.some(
        (i) =>
          !i.purchased &&
          (dupKey(i.name) === nameKey ||
            (parsed.ean != null && i.ean === parsed.ean)),
      )
      if (isDuplicate) {
        showToast(DUPLICATE_TOAST)
        return null
      }
      const tempId = `tmp-${Date.now()}`
      const temp: ListItem = {
        id: tempId,
        list_id: listId,
        name: parsed.name,
        quantity: parsed.quantity,
        purchased_quantity: null,
        brand: parsed.brand,
        stores: parsed.stores,
        purchased: false,
        purchased_at: null,
        purchase_has_receipt: false,
        bought_by_weight: false,
        purchase_ends_at: null,
        ean: parsed.ean ?? null,
        pack: parsed.pack ?? null,
        price: null,
        price_per: null,
        price_store: null,
        added_by: '',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      setItems((prev) => {
        const firstPurchasedIdx = prev.findIndex((i) => i.purchased)
        if (firstPurchasedIdx === -1) return [...prev, temp]
        return [
          ...prev.slice(0, firstPurchasedIdx),
          temp,
          ...prev.slice(firstPurchasedIdx),
        ]
      })
      markWritten(tempId)
      try {
        const created = (await createItem(getToken, listId, {
          name: parsed.name,
          quantity: parsed.quantity,
          brand: parsed.brand,
          stores: parsed.stores,
          ean: parsed.ean ?? null,
          pack: parsed.pack ?? null,
          price: null,
          price_per: null,
          price_store: null,
        })) as ListItem
        setItems((prev) =>
          prev
            .filter((i) => i.id !== created.id)
            .map((i) => (i.id === tempId ? created : i)),
        )
        markWritten(tempId, created.id)
        return created
      } catch (err) {
        setItems((prev) => prev.filter((i) => i.id !== tempId))
        if (err instanceof ApiError && err.status === 409) {
          showToast(DUPLICATE_TOAST)
        } else {
          showToast('No se pudo añadir el producto')
        }
        suspectListGone(err)
        markWritten(tempId)
        return null
      }
    },
    [getToken, listId, showToast, markWritten, suspectListGone],
  )

  const correctItem = useCallback(
    async (itemId: string, patch: Parameters<typeof updateItem>[3]) => {
      if (!isOnline()) {
        showToast(OFFLINE_TOAST)
        return null
      }
      const snapshot = itemsRef.current
      const current = snapshot.find((i) => i.id === itemId)
      if (patch.brand && current) {
        const base = patch.stores ?? current.stores
        const stores = withOwnBrandStore(patch.brand, base)
        if (stores !== base) patch = { ...patch, stores }
      }
      setItems(snapshot.map((i) => (i.id === itemId ? withPatch(i, patch) : i)))
      markWritten(itemId)
      try {
        const saved = await updateItem(getToken, listId, itemId, patch)
        setItems((prev) => prev.map((i) => (i.id === itemId ? saved : i)))
        return saved
      } catch (err) {
        setItems(snapshot)
        showToast('No se pudo actualizar el producto')
        suspectListGone(err)
        return null
      } finally {
        markWritten(itemId)
      }
    },
    [getToken, listId, showToast, markWritten, suspectListGone],
  )

  const removeItem = useCallback(
    async (itemId: string) => {
      if (!isOnline()) {
        showToast(OFFLINE_TOAST)
        return
      }
      const snapshot = itemsRef.current
      setItems((prev) => prev.filter((i) => i.id !== itemId))
      markWritten(itemId)
      try {
        await deleteItem(getToken, listId, itemId)
      } catch (err) {
        setItems(snapshot)
        showToast('No se pudo eliminar el producto')
        suspectListGone(err)
      } finally {
        markWritten(itemId)
      }
    },
    [getToken, listId, showToast, markWritten, suspectListGone],
  )

  const savePrice = useCallback(
    async (
      itemId: string,
      amount: number,
      pricePer: 'KILOGRAM' | null,
      store: string | null,
      purchasedQuantity?: string | null,
    ) => {
      if (!isOnline()) {
        showToast(OFFLINE_TOAST)
        return
      }
      const item = itemsRef.current.find((i) => i.id === itemId)
      const payload = { amount, price_per: pricePer, store }
      const fn = item?.price != null ? updatePrice : logPrice
      try {
        await fn(getToken, listId, itemId, payload)

        if (purchasedQuantity !== undefined) {
          await updateItem(getToken, listId, itemId, {
            purchased_quantity: purchasedQuantity,
          })
        }
      } catch (err) {
        suspectListGone(err)
        throw err
      }

      setItems((prev) =>
        prev.map((i) =>
          i.id === itemId
            ? {
                ...i,
                price: amount,
                price_per: pricePer,
                price_store: store,
                ...(purchasedQuantity !== undefined
                  ? { purchased_quantity: purchasedQuantity }
                  : {}),
              }
            : i,
        ),
      )
      markWritten(itemId)
    },
    [getToken, listId, markWritten, showToast, suspectListGone],
  )

  const displayStore = useMemo(() => {
    const byKey = new Map(
      storeEntries.map((e) => [e.store_key, e.display_name]),
    )
    return (raw: string) => byKey.get(storeKey(raw)) ?? raw
  }, [storeEntries])

  const applyStoreRename = useCallback(
    (renamedKey: string, displayName: string) => {
      setStoreEntries((prev) =>
        prev.map((e) =>
          e.store_key === renamedKey ? { ...e, display_name: displayName } : e,
        ),
      )
      if (cachedMeta.current?.listId === listId) {
        cachedMeta.current.stores = cachedMeta.current.stores.map((e) =>
          e.store_key === renamedKey ? { ...e, display_name: displayName } : e,
        )
      }
    },
    [listId],
  )

  return {
    status,
    items,
    members,
    storeEntries,
    displayStore,
    applyStoreRename,
    togglePurchased,
    addItem,
    correctItem,
    removeItem,
    savePrice,
    retry: fetchAll,
  }
}
